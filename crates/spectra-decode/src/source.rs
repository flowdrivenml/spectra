//! Owned, incremental readers over plain, compressed and archived sources.
//!
//! Each reader holds a fixed amount of memory whatever the file size, and
//! reports a damaged container as an error no later than end of input.

use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::Path,
};

use flate2::read::{DeflateDecoder, MultiGzDecoder};

/// Open `path`, choosing the container by extension. `member` names the entry
/// of a zip or tar.gz archive; without it the archive must hold one file.
pub fn open(path: &Path, member: Option<&str>) -> io::Result<Box<dyn Read>> {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    if name.ends_with(".zip") {
        zip_member(path, member)
    } else if name.ends_with(".tar.gz") || name.ends_with(".tgz") {
        tar_member(path, member)
    } else if member.is_some() {
        Err(invalid(format!(
            "{name} is not an archive; remove `member`"
        )))
    } else if name.ends_with(".gz") {
        Ok(Box::new(MultiGzDecoder::new(File::open(path)?)))
    } else {
        Ok(Box::new(File::open(path)?))
    }
}

fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

fn only(mut names: Vec<String>, member: Option<&str>) -> io::Result<String> {
    match member {
        Some(member) => Ok(member.to_string()),
        None if names.len() == 1 => Ok(names.remove(0)),
        None => Err(invalid(format!(
            "archive holds {} files; name one with `member`",
            names.len()
        ))),
    }
}

/// Verifies the length and checksum recorded for a zip entry.
struct Checked<R> {
    inner: R,
    hasher: crc32fast::Hasher,
    remaining: u64,
    crc32: u32,
}

impl<R: Read> Read for Checked<R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let count = self.inner.read(buffer)?;
        self.hasher.update(&buffer[..count]);
        self.remaining = self
            .remaining
            .checked_sub(count as u64)
            .ok_or_else(|| invalid("zip entry is longer than recorded"))?;
        if count == 0
            && !buffer.is_empty()
            && (self.remaining != 0 || self.hasher.clone().finalize() != self.crc32)
        {
            return Err(invalid("zip entry is truncated or has a wrong checksum"));
        }
        Ok(count)
    }
}

fn zip_member(path: &Path, member: Option<&str>) -> io::Result<Box<dyn Read>> {
    let mut archive = zip::ZipArchive::new(File::open(path)?).map_err(io::Error::other)?;
    let names = archive
        .file_names()
        .collect::<Result<Vec<_>, _>>()
        .map_err(io::Error::other)?
        .into_iter()
        .filter(|name| !name.ends_with('/'))
        .map(|name| name.into_owned())
        .collect();
    let name = only(names, member)?;
    let index = archive
        .index_for_name(&name)
        .ok_or_else(|| invalid(format!("no member {name} in archive")))?;
    let (start, compressed, size, crc32, method) = {
        let entry = archive.by_index_raw(index).map_err(io::Error::other)?;
        (
            entry.data_start(),
            entry.compressed_size(),
            entry.size(),
            entry.crc32(),
            entry.compression(),
        )
    };
    let start = start.ok_or_else(|| invalid("zip entry has no data offset"))?;
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(start))?;
    let data = file.take(compressed);
    let inner: Box<dyn Read> = match method {
        zip::CompressionMethod::Stored => Box::new(data),
        zip::CompressionMethod::Deflated => Box::new(DeflateDecoder::new(data)),
        other => return Err(invalid(format!("unsupported zip compression {other}"))),
    };
    Ok(Box::new(Checked {
        inner,
        hasher: crc32fast::Hasher::new(),
        remaining: size,
        crc32,
    }))
}

/// A tar member followed by the rest of the stream, which is drained at end of
/// member so the gzip trailer is checked.
struct Member {
    stream: MultiGzDecoder<File>,
    remaining: u64,
}

impl Read for Member {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if buffer.is_empty() {
            return Ok(0);
        }
        if self.remaining == 0 {
            io::copy(&mut self.stream, &mut io::sink())?;
            return Ok(0);
        }
        let limit = buffer
            .len()
            .min(self.remaining.try_into().unwrap_or(usize::MAX));
        let count = self.stream.read(&mut buffer[..limit])?;
        if count == 0 {
            return Err(invalid("tar member is truncated"));
        }
        self.remaining -= count as u64;
        Ok(count)
    }
}

/// Reads the archive twice: once to find the member, once to stream it.
fn tar_member(path: &Path, member: Option<&str>) -> io::Result<Box<dyn Read>> {
    let mut found: Vec<(String, u64, u64)> = Vec::new();
    let mut files = 0;
    let mut archive = tar::Archive::new(MultiGzDecoder::new(File::open(path)?));
    for entry in archive.entries()? {
        let entry = entry?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        files += 1;
        let name = entry.path()?.to_string_lossy().into_owned();
        if member.map_or(files == 1, |member| member == name) {
            found.push((name, entry.raw_file_position(), entry.size()));
        }
    }
    if member.is_none() && files != 1 {
        return Err(invalid(format!(
            "archive holds {files} files; name one with `member`"
        )));
    }
    let [(_, position, size)] = found[..] else {
        return Err(invalid("archive member is missing or ambiguous"));
    };
    let mut stream = MultiGzDecoder::new(File::open(path)?);
    io::copy(&mut (&mut stream).take(position), &mut io::sink())?;
    Ok(Box::new(Member {
        stream,
        remaining: size,
    }))
}
