"""Derive the site emblem from logo concept 01.

The concept is cropped to its emblem (which leaves out the large wordmark) and
the misspelled lettering on the triangle's right side is repainted as SPECTRA.
Nothing else is changed, and the original GIF is not touched.

Needs Pillow and a bold sans-serif font:
    python3 scripts/emblem.py /path/to/Inter-Bold.otf
"""

import math
import sys

from PIL import Image, ImageDraw, ImageFont

SOURCE = "content/assets/logos/concept-01.gif"
CROP = (439, 0, 959, 480)
START, END = (800.6, 201.4), (896.4, 365.4)  # centre line of the old lettering
SCALE = 6
TEXT = "SPECTRA · MMXXVI"


def lettering(font_path, length, fill):
    """A horizontal strip with letter-spaced text, at SCALE resolution."""
    font = ImageFont.truetype(font_path, round(11.4 * SCALE))
    widths = [font.getlength(c) for c in TEXT]
    gap = (length * SCALE - sum(widths)) / (len(TEXT) - 1)
    height = 14 * SCALE
    strip = Image.new("RGBA", (round((length + 8) * SCALE), height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(strip)
    x = 4 * SCALE
    for character, width in zip(TEXT, widths):
        draw.text((x, height / 2), character, font=font, fill=fill, anchor="lm")
        x += width + gap
    return strip


def main(font_path):
    dx, dy = END[0] - START[0], END[1] - START[1]
    length = math.hypot(dx, dy)
    ux, uy = dx / length, dy / length

    def point(along, across):
        return (
            (START[0] + ux * along - uy * across) * SCALE,
            (START[1] + uy * along + ux * across) * SCALE,
        )

    source = Image.open(SOURCE)
    band = source.convert("RGB").getpixel((round(START[0] - 7 * ux), round(START[1] - 7 * uy)))
    text = lettering(font_path, length, (255, 247, 244, 255)).rotate(
        -math.degrees(math.atan2(dy, dx)), expand=True, resample=Image.BICUBIC
    )
    centre = point(length / 2, 0)
    patch = Image.new("RGBA", (960 * SCALE, 480 * SCALE), (0, 0, 0, 0))
    ImageDraw.Draw(patch).polygon(
        [point(-4, -6.4), point(length + 4, -6.4), point(length + 4, 6.4), point(-4, 6.4)],
        fill=(*band, 255),
    )
    patch.alpha_composite(
        text, (round(centre[0] - text.width / 2), round(centre[1] - text.height / 2))
    )
    patch = patch.resize((960, 480), Image.LANCZOS)

    frames, durations = [], []
    for index in range(source.n_frames):
        source.seek(index)
        frame = source.convert("RGBA")
        frame.alpha_composite(patch)
        frames.append(frame.convert("RGB").crop(CROP))
        durations.append(source.info.get("duration", 80))
    frames[0].save("content/assets/brand/emblem.png", optimize=True)
    frames[0].save(
        "content/assets/brand/emblem.webp",
        save_all=True,
        append_images=frames[1:],
        duration=durations,
        loop=0,
        quality=82,
        method=4,
    )


if __name__ == "__main__":
    main(sys.argv[1])
