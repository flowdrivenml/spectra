use std::fs;

use spectra_config::{ConfigError, Mode, resolve};

fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (name, text) in files {
        let path = dir.path().join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    dir
}

const LAYERED: &[(&str, &str)] = &[
    (
        "spectra.toml",
        "schema_version = 1\nprofile = 'config/profile.toml'\npipeline = 'config/pipeline.toml'\n\
         include = ['config/instrument.toml']\n[project]\nname = 'p'\n[execution]\nbatch_rows = 20\n",
    ),
    (
        "config/profile.toml",
        "[execution]\nbatch_rows = 10\nworkers = 3\n",
    ),
    (
        "config/pipeline.toml",
        "include = ['config/merge.toml']\n[execution]\nmode = 'hybrid'\n",
    ),
    (
        "config/merge.toml",
        "[merge]\nimplementation = 'linear_scan'\n",
    ),
    (
        "config/instrument.toml",
        "[instruments.btc]\nexchange='bybit'\nid=1\nsymbol='BTCUSDT'\nbase='BTC'\nquote='USDT'\n\
         kind='spot'\ntick_size='0.01'\n",
    ),
];

#[test]
fn layers_apply_in_order_and_every_value_has_an_origin() {
    let dir = project(LAYERED);
    let entry = dir.path().join("spectra.toml");
    let resolved = resolve(&entry, &[]).unwrap();
    let p = &resolved.project;
    assert_eq!(
        (
            p.execution.batch_rows,
            p.execution.workers,
            p.execution.mode
        ),
        (20, 3, Mode::Hybrid)
    );
    assert_eq!(p.merge.implementation, "linear_scan");
    let origin = |key: &str| resolved.explain(key)[0].2.to_string();
    assert_eq!(origin("execution.batch_rows"), "project file spectra.toml");
    assert_eq!(
        origin("execution.workers"),
        "profile file config/profile.toml"
    );
    assert_eq!(
        origin("merge.implementation"),
        "pipeline file config/merge.toml"
    );
    assert_eq!(origin("merge.ordering"), "default");
    assert_eq!(resolved.explain("instruments.btc").len(), 7);
    let overridden = resolve(
        &entry,
        &["execution.workers=8".into(), "project.name=x".into()],
    )
    .unwrap();
    assert_eq!(overridden.project.execution.workers, 8);
    assert_eq!(overridden.project.project.name, "x");
    assert_eq!(
        overridden.explain("execution.workers")[0].2.layer,
        "override"
    );
    assert_eq!(resolved.to_toml(), resolve(&entry, &[]).unwrap().to_toml());
    assert_eq!(
        resolved.path("data"),
        dir.path().canonicalize().unwrap().join("data")
    );
}

fn error(files: &[(&str, &str)]) -> ConfigError {
    let dir = project(files);
    resolve(&dir.path().join("spectra.toml"), &[]).unwrap_err()
}

#[test]
fn one_layer_may_not_define_a_key_twice() {
    for second in [
        "[merge]\nimplementation='b'\n",
        "[merge.implementation]\nx=1\n",
    ] {
        let found = error(&[
            (
                "spectra.toml",
                "schema_version=1\ninclude=['a.toml','b.toml']\n",
            ),
            ("a.toml", "[merge]\nimplementation='a'\n"),
            ("b.toml", second),
        ]);
        assert!(matches!(found, ConfigError::Conflict { .. }), "{found}");
    }
}

#[test]
fn cycles_missing_files_versions_and_unknown_keys_are_refused() {
    let cycle = error(&[
        ("spectra.toml", "schema_version=1\ninclude=['a.toml']\n"),
        ("a.toml", "include=['spectra.toml']\n"),
    ]);
    assert!(matches!(cycle, ConfigError::Cycle(_)), "{cycle}");
    let missing = error(&[("spectra.toml", "schema_version=1\ninclude=['no.toml']\n")]);
    assert!(matches!(missing, ConfigError::Read { .. }), "{missing}");
    for text in ["", "schema_version=2\n"] {
        let found = error(&[("spectra.toml", text)]);
        assert!(matches!(found, ConfigError::Version { .. }), "{found}");
    }
    let unknown = error(&[("spectra.toml", "schema_version=1\n[merge]\nstrategy='x'\n")]);
    assert!(
        unknown.to_string().contains("project file spectra.toml"),
        "{unknown}"
    );
    let wrong_type = error(&[(
        "spectra.toml",
        "schema_version=1\n[execution]\nworkers='many'\n",
    )]);
    assert!(
        matches!(wrong_type, ConfigError::Invalid { .. }),
        "{wrong_type}"
    );
    // A float cannot stand in for exact decimal text.
    let float = error(&[(
        "spectra.toml",
        "schema_version=1\n[instruments.a]\nexchange='bybit'\nid=1\nsymbol='A'\nbase='A'\n\
         quote='B'\nkind='spot'\ntick_size=0.01\n",
    )]);
    assert!(matches!(float, ConfigError::Invalid { .. }), "{float}");
}
