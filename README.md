# Lesson room: two-device demo

Static pages for a private one-on-one chess lesson room with a shared board. The board stays in step on two devices, and a device that drops out and rejoins gets the current position.

- `index.html`: the demo. Two framed phones (student and coach) in one fresh room, Lock screen and Wake up buttons, and a QR code to join from your own phone.
- `room.html`: the lesson room a student or coach opens from their link.
- `desk.html`: the team desk (requests, room creation, links).
- `request.html`: the student request form.

The pages need the room server (a Cloudflare Worker, in the kit) for real two-device use. Put its address in `config.js`. If no server is reachable, the demo page runs both phones on an in-page copy of the room and says so.

## Measured

- **Sync by tapping:** 220 of 220 moves, alternating between an iPhone 13 and a Pixel 7 profile, left both boards equal to the room server after every move.
- **Time to show on the other phone (median / 95th percentile):** 55 ms / 71 ms on one machine; 155 ms / 172 ms with 100 ms round trip added; 354 ms / 359 ms with 300 ms added.
- **Lost signal:** coach phone cut off while the student played 1 to 3 moves: 20 of 20 caught up (median 316 ms, worst 560 ms after the network returned); 20 of 20 said exactly how many moves were missed.
- **Screen lock:** page JavaScript paused through the debugger and its connection closed while 2 moves were played: 10 of 10 caught up, median 53 ms after waking.
- **Silent drop** (data stops, nothing closes): noticed within 8.0 s; 4 of 4 caught up.
- **Stuck WebSocket** (WebKit bug 308073 reproduced with a proxy that never answers the upgrade): on the backup line in 67 ms; 6 of 6 moves from the stuck phone accepted; the other phone's moves seen within 1.3 s; back on WebSocket 845 ms after the stall cleared.
- **Simultaneous moves** (40 ms delay each way): 30 of 30 had exactly one move accepted; 30 of 30 ended with equal boards; 30 of 30 told the other phone.
- **Server restart mid-lesson:** 3 of 3 kept the position; both phones live again a median 129 ms after the server returned.
- **Refused:** 100/100 illegal moves, 40/40 coach commands from the student link, 20/20 wrong or altered links, 10/10 student moves while locked.
- **Coach set-up through the UI:** position on the student board 62 ms after pressing the button; student saw the "setting up" notice; take-back worked; locked-board taps ignored; a position missing a king could not be sent ("Not playable yet: missing black king.").
- **Tests:** 25 of 25 pass (room rules 13/13, room server 12/12).
- **Planted bugs:** 21 of 21 deliberate changes to the room rules and server were caught by the tests.
- **Page checks:** 65 of 65 pass (accessibility scans, 360 px phone width, keyboard-only move, wrong link, request form, desk, in-page fallback).
- Environment: Chromium 153.0.8010.12; Cloudflare workerd via wrangler dev 4.165.0; one machine; delays are added by a proxy in front of each phone.

## Not measured

- Real iPhones and Android phones. The phones here are Chromium with iPhone 13 and Pixel 7 profiles; Safari itself was not run.
- Real mobile networks and Cloudflare's hosted servers. Everything ran on one machine against Cloudflare's local runtime (workerd), so the timings above are not internet timings.
- Many lessons at once, or many people in one room.
- The screen-lock case is a stand-in: the page's JavaScript is paused through the browser debugger and its connection closed, which is what iOS does to a suspended page; the real iOS behaviour was not observed.
- The stuck-WebSocket case is reproduced with a proxy that never answers; the Safari bug itself was not triggered.
- Email or SMS notifications for new requests are not built; requests show on the desk.
- Sign-in for the desk is one shared team key, not separate accounts.
- No recording of lessons, clocks, or engine analysis.

Prepared by Santiago.
