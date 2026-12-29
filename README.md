# mnloc GitHub Action

Run the read-only `mnloc` catalog validator in a GitHub Actions workflow. The action installs a SHA-256-pinned wheel from the matching public toolkit release into a temporary directory, checks two files inside the runner workspace, and removes the temporary install afterward. It never rewrites catalog files or prints translation values.

```yaml
name: Localization QA
on: [push, pull_request]

permissions:
  contents: read

jobs:
  catalog:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: KaZu-2K/mnloc-action@v0.1.0
        with:
          source: localization/source.json
          translation: localization/mn.json
          locale: mn
          fail-on: error
```

The action checks JSON and locale-column CSV files. Set `source-locale` to select the source column. Set `fail-on` to `error`, `warning` or `never`. Choosing `never` still reports findings. Invalid files and installation failures still fail the step.

The example uses the published `v0.1.0` Action with its original defaults. For custom `source-locale`, `fail-on` or `package-version` values, use a commit or release containing the hyphenated input fix. This revision defaults to toolkit `0.1.1` and also accepts `package-version: "0.1.0"`. Both wheels are pinned to GitHub release assets by SHA-256.

Outputs are `status`, `error-count`, and `warning-count`. The step summary reports counts only. Input paths must resolve inside `GITHUB_WORKSPACE`; paths are passed as separate process arguments without a shell. The action does not call translation APIs, use extra credits, store catalog contents, or write a JSON report.

## Limits

The action performs structural QA only. It does not assess translation quality, extract game files, or change source/translation files. A failed step reports issue counts but omits catalog keys and values from logs. The package download requires normal GitHub runner access to the public GitHub release asset.

See the toolkit's [supported formats](https://github.com/KaZu-2K/mongolian-localization-toolkit/blob/main/docs/FORMATS.md), [security notes](https://github.com/KaZu-2K/mongolian-localization-toolkit/blob/main/SECURITY.md), and [benchmark limits](https://github.com/KaZu-2K/mongolian-localization-toolkit/blob/main/docs/BENCHMARKS.md).
