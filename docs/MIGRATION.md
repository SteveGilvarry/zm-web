# Migrating from the PHP UI

zm-web replaces ZoneMinder's PHP web interface. It talks only to zm-api, so anything zm-api does not serve, zm-web cannot do. This page lists what the PHP UI does that zm-web 1.0 does not, and why.

Some of it is left out on purpose. The 1.0 design names these as non-goals:

- Bandwidth profiles (the High, Medium and Low tabs and the header dropdown). This one is the maintainer's decision, not a missing route.
- X10 devices.
- The donate popup.
- Host shutdown. zm-api declined it in [zm-api#37](https://github.com/ZoneMinder/zm-api/issues/37).
- ZoneMinder's Snapshots feature.
- The live-stream session controls zm-api will not build ([zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138), closed as not planned): pause from the buffer, frame-rate cap, stream quality, viewing statistics and the analysis overlay.
- Running filters on the server ([zm-api#31](https://github.com/ZoneMinder/zm-api/issues/31), closed as not planned).
- Multi-server installs. 1.0 supports one server. zm-api fixed its multi-server bug in [zm-api#230](https://github.com/ZoneMinder/zm-api/issues/230), but nothing in zm-web has been tested against a second server.
- Translations beyond what the seeder produces from ZoneMinder's language files.

The rest waits on zm-api. Where a ticket exists the table links it. "No ticket yet" means the gap is known and a ticket is being drafted.

## Unserved in 1.0

Row ids refer to the parity measurement of 2026-12-06 against ZoneMinder 1.39.59.

| Area | Row | What the PHP UI does | Why zm-web does not | What zm-web shows instead |
|---|---|---|---|---|
| Console | H8 | The logout dialog lists the other logged-in users, with username, IP address and last access. | zm-api no longer has a sessions route. Waiting on [zm-api#305](https://github.com/ZoneMinder/zm-api/issues/305). | The logout dialog names the current login only. |
| Console | H12 | A Shutdown button in the header when `ZM_SYSTEM_SHUTDOWN` is on. | Non-goal: host shutdown ([zm-api#37](https://github.com/ZoneMinder/zm-api/issues/37) declined it). | No button. Shut the host down from the operating system. |
| Console | S0 | A bandwidth dropdown (High, Medium, Low) in the header. | Non-goal: bandwidth profiles, by the maintainer's decision. | No dropdown. Streams use the same settings on every page. |
| Console | F6 | A Server filter above the monitor table when there is more than one server. | Non-goal: multi-server installs. | No Server filter on a single-server install. Not tested with a second server. |
| Console | T19 | A donate popup. | Non-goal: the donate popup. | Nothing. |
| Console | C11 | A Server column in the monitor table. | Non-goal: multi-server installs. | Not tested with a second server. |
| Watch | 5 | A Settings button that opens brightness, contrast, hue and colour sliders for a local (V4L2) monitor. Other monitors get the button disabled, titled "Settings only available for Local monitors." | zm-api has no live picture-settings route. Waiting on [zm-api#182](https://github.com/ZoneMinder/zm-api/issues/182). | No Settings button. |
| Watch | 10 | A "Use old ZoomPan" checkbox. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). | Nothing. |
| Watch | 11 | A Rate select, from Unlimited down to 20 fps, that caps the stream's frame rate. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). Starting a live stream takes no frame-rate cap. | No rate control. The stream plays at the rate zm-api sends. |
| Watch | 13 | A stream channel select: Restream, Camera Direct Primary or Camera Direct Secondary. | Starting a live stream takes no channel. Waiting on [zm-api#178](https://github.com/ZoneMinder/zm-api/issues/178). | No select. zm-api picks the source. |
| Watch | 14 | A stream quality select, from +50 % to -50 %. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). Starting a live stream takes no scale. | No quality control. |
| Watch | 28 | Rate, Delay and Buffer readouts under the stream. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). zm-api reports no viewing statistics. | No readouts. |
| Watch | 32 | Rewind, Step back, Step forward and Fast forward buttons, drawn disabled on a live stream. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). | No buttons. Pause and Play act on the browser's video, and Play resumes at the live edge. |
| Watch | 36 | Show Analysis, which draws the motion analysis over the live stream. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). | Nothing. |
| Watch | 50 | A white balance rocker with Auto and Man buttons on the PTZ panel. | zm-api has no white balance command. [zm-api#146](https://github.com/ZoneMinder/zm-api/issues/146) closed without adding one. | The PTZ panel has no white balance control. |
| Events | T9b | Clicking the Tags column header sorts the list by tag. | zm-api cannot sort events by tag. [zm-api#136](https://github.com/ZoneMinder/zm-api/issues/136) closed without it. No ticket yet. | The Tags header does nothing when clicked. |
| Events | F28 | Execute runs every action the filter has over every matching event, on the server. | Non-goal: [zm-api#31](https://github.com/ZoneMinder/zm-api/issues/31). | Execute applies archive, unarchive and delete only. |
| Events | F32 | Debug opens a dialog with the filter's SQL, the match count and MySQL's EXPLAIN. | Non-goal: [zm-api#31](https://github.com/ZoneMinder/zm-api/issues/31). | Debug prints the filter's parsed rules and whether zm-api can evaluate them. |
| Events | F35 | Saving or deleting a background filter starts or stops it in zmfilter. | Non-goal: [zm-api#31](https://github.com/ZoneMinder/zm-api/issues/31). zm-api serves no zmfilter control. | Save and Delete change the filter only. |
| Events | F41 | Execute reports whether the filter ran. | Non-goal: [zm-api#31](https://github.com/ZoneMinder/zm-api/issues/31). | No report, since the filter does not run on the server. |
| Montage | M6 | A Rate select, from Unlimited down to 20 fps. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). | No rate control. |
| Montage | M7 | A stream quality select, from +50 % to -50 %. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). | No quality control. |
| Montage | Snapshot | A Snapshot button when `ZM_FEATURES_SNAPSHOTS` is on. | Non-goal: ZoneMinder's Snapshots feature. | No button. |
| Montage review | Snapshot (live mode) | A Snapshot button in live mode. | Non-goal: ZoneMinder's Snapshots feature. | No button. |
| Monitor editor | 8 | A Probe button that opens the monitor probe page. | zm-api can only discover ONVIF cameras. Waiting on [zm-api#181](https://github.com/ZoneMinder/zm-api/issues/181). | An ONVIF probe button, which finds ONVIF cameras on the network. |
| Monitor editor | 148 | The probe page lists local V4L2 devices and known network cameras it finds through ARP, and fills in the monitor from a pick. | As row 8: [zm-api#181](https://github.com/ZoneMinder/zm-api/issues/181). | ONVIF probe only. Type a local device path by hand. |
| Monitor editor | 22 | An Id field on a new monitor, with "Some available ids: …" beneath it. | Creating a monitor through zm-api takes no Id. No ticket yet. | No Id field. zm-api assigns the next Id. |
| Monitor editor | 204 | An "ONVIF Subscription" line showing whether zmc holds an ONVIF event subscription. | zm-api reports no subscription state. No ticket yet. | Nothing. |
| Monitor editor | 210 | "Try these settings on a past event" replays an event through the draft zone settings and shows which frames would alarm. | zm-api has no zone test route. No ticket yet. | Nothing. Save the zone and watch the live stream or new events. |
| Zones | 164 | An Analyse toggle and Pause/Play in the zone editor. | Non-goal: [zm-api#138](https://github.com/ZoneMinder/zm-api/issues/138). | Nothing. |
| Options | O12 | High, Medium and Low B/W tabs. | Non-goal: bandwidth profiles, by the maintainer's decision. | No tabs. |
| Options | O13 | An X10 tab. | Non-goal: X10. | No tab. |
| Options | F20 | The `ZM_BANDWIDTH_DEFAULT` option. | Non-goal: bandwidth profiles, by the maintainer's decision. | Not listed. |
| Options | U3 | A Bandwidth column in the users list. | Non-goal: bandwidth profiles, by the maintainer's decision. | No column. |
| Options | E9 | A maximum bandwidth setting in the user editor. | Non-goal: bandwidth profiles, by the maintainer's decision. | No setting. |
| Options | D1 | The X10 devices list. | Non-goal: X10. | No list. |
| Options | V1 | Mark and Delete marked on the Servers tab. | Non-goal: multi-server installs. | The Servers page has these controls. They are not tested with a second server. |
| Options | V4 | CPU load shown in red above 5 on the Servers tab. | Non-goal: multi-server installs. | As V1. |
| Options | V5 | Free and total memory and swap per server. | Non-goal: multi-server installs. | As V1. |
| Options | V6 | The Run … Process columns per server. | Non-goal: multi-server installs. | As V1. |
| Options | L9 | A Server filter on the log page when there is more than one server. | Non-goal: multi-server installs. | Not tested with a second server. |
