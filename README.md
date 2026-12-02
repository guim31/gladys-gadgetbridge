# Gadgetbridge for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration that brings the
data of your watches and bands into Gladys through
[Gadgetbridge](https://gadgetbridge.org), the free Android app that talks to
them without the cloud of their manufacturer: steps of the day, heart rate,
resting heart rate, sleep of the night, battery and the date of the last data,
one Gladys device per watch.

> **Developed without the hardware: feedback welcome.** The reader is tested
> against databases built from the Gadgetbridge schema (Mi Band and Amazfit,
> Xiaomi, Bangle.js, Pebble), not against real watches.

## How it works

Gadgetbridge has no network interface. Its **auto export** writes the SQLite
database to a folder of the phone on a schedule; a sync tool (Syncthing,
Nextcloud…) brings the file to the machine of Gladys, into the folder Gladys
gives this integration. The integration looks at the file every minute, and
when it changed copies it and reads the copy, read-only. The export itself is
never modified.

The tables are found by what Gadgetbridge's families share rather than by a
fixed list: steps and heart rate come from every `*ACTIVITY_SAMPLE` table
(about 37 device families), resting heart rate from the `*HEART_RATE_RESTING_SAMPLE`
tables and the Xiaomi daily summaries, sleep from the Xiaomi sleep sessions or
from the activity kinds of Mi Band 2 and later, Amazfit, Bangle.js and
PineTime, battery from `BATTERY_LEVEL`.

## Requirements

- Gladys Assistant 5.1 or later.
- Gadgetbridge on an Android phone, with its database auto export turned on.
- A sync tool bringing the export to the machine of Gladys.

## Installation

In Gladys: **Integrations → Install from GitHub**, address
`https://github.com/guim31/gladys-gadgetbridge`. Then follow the
[documentation](docs/en.md) ([français](docs/fr.md), [Deutsch](docs/de.md),
[español](docs/es.md)). With a standard installation, the export goes in:

```
/var/lib/gladysassistant/external-integrations/ext-guim31-gladys-gadgetbridge/gadgetbridge
```

## What you get

- One device per watch or band, read-only: steps today, heart rate, resting
  heart rate, sleep last night, battery, last data received.
- A dashboard widget: steps against the goal, sleep, heart rate, battery and
  freshness of the export.
- Two scene triggers: step goal reached (once a day per watch) and export late.
- A **Check the export** action on the configuration page.

## Limits

- Figures are as fresh as the last export (every hour, typically).
- Sleep is read for Xiaomi (new protocol), Mi Band 2 and later, Amazfit,
  Bangle.js and PineTime only; the other families keep that feature empty.
- The export is copied at each change: large databases cost disk space.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

Node 22.13 or later (the reader uses the built-in `node:sqlite`, no native
dependency). The tests build Gadgetbridge databases from the schema of the
app (`test/helpers/gadgetbridge-db.js`) and run the integration against the
SDK's fake Gladys.

## Credits

- [Gadgetbridge](https://codeberg.org/Freeyourgadget/Gadgetbridge) (AGPL-3.0):
  its database schema (`GBDaoGenerator.java`) and activity codes were read to
  write the reader; no code was copied. The cover shows the Gadgetbridge logo,
  licensed CC BY-SA 4.0 by the Gadgetbridge contributors.
- Built from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js).

Gadgetbridge is a project of its contributors; this integration is not
affiliated with the Gadgetbridge project.

## License

Apache-2.0, see [LICENSE](LICENSE).
