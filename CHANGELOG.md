# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- Reads the database auto export of Gadgetbridge, synced into the folder of
  the integration, read-only: the export is copied, never modified.
- One device per watch or band: steps today, heart rate, resting heart rate,
  sleep last night, battery and date of the last data.
- Steps and heart rate for every Gadgetbridge family that stores activity
  samples; sleep for Xiaomi (new protocol), Mi Band 2 and later, Amazfit,
  Bangle.js and PineTime.
- Dashboard widget "Watch summary".
- Scene triggers "Step goal reached" and "Export late".
- Configuration action "Check the export".
- Documentation in English, French, German and Spanish.
