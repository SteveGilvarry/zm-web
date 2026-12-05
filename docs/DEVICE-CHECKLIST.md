# Real-device checklist

This is a short manual pass for live video on real browsers. Playwright's WebKit is not Safari and its Chromium may lack H.264, so the automated suite cannot vouch for playback.
Run it at the R1 measurement and on every release candidate, one table per device, against a build that is already deployed.
Phones reach the app at the deployed URL over HTTPS, because browsers refuse WebRTC on plain `http://` away from `localhost`.
Minimum versions are in the README under "Browsers": Chrome 111, Firefox 115, Safari and iOS Safari 16.4. Safari needs H.264 `42e01f`/`640c1f` in the WebRTC offer.
If a camera has no audio or no PTZ, write "n/a" in Pass / Fail and the reason in Notes.

## Safari on macOS

Browser version:  
OS version:  
Date:  
Build or tag:  

| Check | How to do it | Pass / Fail | Notes |
|---|---|---|---|
| Login | Open the deployed URL and sign in. | | |
| Console thumbnails go live | Open the console and wait ten seconds. | | |
| Watch over WebRTC | Open a monitor, choose WebRTC under Stream Protocol, wait for the picture. | | |
| Watch over HLS | Choose HLS under Stream Protocol and wait for the picture. Safari plays HLS natively. | | |
| Rotated camera fills its frame | Open a monitor with a rotated orientation. Look for letterbox bars or cropped edges. | | |
| Fullscreen in and out | Use the Fullscreen button, then press Esc. | | |
| Audio and volume | Use Unmute and the volume control on a monitor with audio. | | |
| Event playback, seek and rate | Open an event, play it, drag the seek bar, change Speed. | | |
| Montage with four cells for two minutes | Open Montage with four monitors and leave it two minutes. Look for a frozen cell. | | |
| Montage Review scrub | Open Montage Review, press Play, drag the timeline. | | |
| PTZ pad if a camera has one | Open a PTZ monitor, press each arrow and one preset. | | |
| Zone editor drag | Open a monitor's Zones, drag a point, then drag a whole zone. | | |
| Classic skin on the same pages | Repeat the watch, event and montage rows with `?skin=classic`. | | |

## Safari on iPhone

Browser version:  
OS version:  
Date:  
Build or tag:  

| Check | How to do it | Pass / Fail | Notes |
|---|---|---|---|
| Login | Open the deployed HTTPS URL in Safari and sign in. | | |
| Console thumbnails go live | Open the console and wait ten seconds. Turn Low Power Mode off first. | | |
| Watch over WebRTC | Open a monitor, choose WebRTC under Stream Protocol, wait for the picture. | | |
| Watch over HLS | Choose HLS under Stream Protocol and wait for the picture. | | |
| Rotated camera fills its frame | Open a rotated monitor in portrait, then turn the phone to landscape. | | |
| Fullscreen in and out | Use the Fullscreen button. The iOS video player takes over; close it with Done. | | |
| Audio and volume | Use Unmute and the hardware volume buttons. Check the silent switch is off. | | |
| Event playback, seek and rate | Open an event, play it, drag the seek bar with a finger, change Speed. | | |
| Montage with four cells for two minutes | Open Montage with four monitors and keep the screen awake for two minutes. | | |
| Montage Review scrub | Open Montage Review, press Play, drag the timeline with a finger. | | |
| PTZ pad if a camera has one | Tap each arrow and one preset. The page should not scroll or zoom. | | |
| Zone editor drag | Drag a point and a whole zone with one finger. Pinch with two fingers and check the page does not zoom. | | |
| Classic skin on the same pages | Repeat the watch, event and montage rows with `?skin=classic`. | | |

## Chrome on Android

Browser version:  
OS version:  
Date:  
Build or tag:  

| Check | How to do it | Pass / Fail | Notes |
|---|---|---|---|
| Login | Open the deployed HTTPS URL in Chrome and sign in. | | |
| Console thumbnails go live | Open the console and wait ten seconds. | | |
| Watch over WebRTC | Open a monitor, choose WebRTC under Stream Protocol, wait for the picture. | | |
| Watch over HLS | Choose HLS under Stream Protocol and wait for the picture. This path uses hls.js. | | |
| Rotated camera fills its frame | Open a rotated monitor in portrait, then turn the phone to landscape. | | |
| Fullscreen in and out | Use the Fullscreen button, then the system back gesture. | | |
| Audio and volume | Use Unmute and the hardware volume buttons. | | |
| Event playback, seek and rate | Open an event, play it, drag the seek bar with a finger, change Speed. | | |
| Montage with four cells for two minutes | Open Montage with four monitors and keep the screen awake for two minutes. | | |
| Montage Review scrub | Open Montage Review, press Play, drag the timeline with a finger. | | |
| PTZ pad if a camera has one | Tap each arrow and one preset. The page should not scroll or zoom. | | |
| Zone editor drag | Drag a point and a whole zone with one finger. Pinch with two fingers and check the page does not zoom. | | |
| Classic skin on the same pages | Repeat the watch, event and montage rows with `?skin=classic`. | | |

## Firefox desktop

Browser version:  
OS version:  
Date:  
Build or tag:  

| Check | How to do it | Pass / Fail | Notes |
|---|---|---|---|
| Login | Open the deployed URL in Firefox and sign in. | | |
| Console thumbnails go live | Open the console and wait ten seconds. | | |
| Watch over WebRTC | Open a monitor, choose WebRTC under Stream Protocol, wait for the picture. | | |
| Watch over HLS | Choose HLS under Stream Protocol and wait for the picture. This path uses hls.js. | | |
| Rotated camera fills its frame | Open a monitor with a rotated orientation. Look for letterbox bars or cropped edges. | | |
| Fullscreen in and out | Use the Fullscreen button, then press Esc. | | |
| Audio and volume | Use Unmute and the volume control on a monitor with audio. | | |
| Event playback, seek and rate | Open an event, play it, drag the seek bar, change Speed. | | |
| Montage with four cells for two minutes | Open Montage with four monitors and leave it two minutes. Look for a frozen cell. | | |
| Montage Review scrub | Open Montage Review, press Play, drag the timeline. | | |
| PTZ pad if a camera has one | Open a PTZ monitor, press each arrow and one preset. | | |
| Zone editor drag | Open a monitor's Zones, drag a point, then drag a whole zone. | | |
| Classic skin on the same pages | Repeat the watch, event and montage rows with `?skin=classic`. | | |

## Recording results

Copy each table's results, with the browser versions, into the done log of `docs/PRODUCTION-READINESS-PLAN.md`.
Every Fail becomes an issue before the release candidate proceeds. Link the issue in Notes.
