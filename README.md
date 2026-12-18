<p align="center">
  <img src="build/icon.png" width="128" alt="Opentube logo">
</p>

<h1 align="center">Opentube</h1>

<p align="center">
  A private YouTube client for macOS.<br>
  No Google account, no ads, no tracking. Your library stays on your Mac.
</p>

<p align="center">
  <a href="https://github.com/Helion57/opentube/releases/latest"><b>Download for macOS</b></a>
  &nbsp;·&nbsp; MIT licensed &nbsp;·&nbsp; Apple silicon (M1 or later)
</p>

---

> **Unofficial.** Opentube is an independent open-source project. It is not affiliated with, endorsed by, or sponsored by YouTube or Google. "YouTube" is a trademark of Google LLC.

## Features

- **No account, no ads, no tracking.** Watch, search and subscribe without signing in to Google.
- **Your library is local.** Subscriptions, history, playlists and Watch Later live in a single JSON file on your Mac, which you can back up or move.
- **Subscriptions without an account.** Channel feeds come from RSS, so they load fast and nobody learns what you follow.
- **Local recommendations.** The Home feed is built on your Mac from what you watch, not by a server profile.
- **SponsorBlock, Return YouTube Dislike and DeArrow** built in. Only a short hash of the video ID is sent, so those services can't see which video you're watching.
- **Downloads.** Save video or audio with the bundled yt-dlp and ffmpeg, to `~/Downloads/Opentube` by default. yt-dlp can update itself from Settings.
- **A full player.** Theater mode, picture-in-picture, chapters, captions, playback speed, live chat, a queue, and hover previews with sound.
- **Shorts, channels, playlists, comments** and live streams.
- **Same keyboard shortcuts as YouTube**: K, J, L, F, T, I, M, C and more.
- **Import from anywhere.** Google Takeout, FreeTube, NewPipe, Invidious, OPML, or an Opentube backup. Importing only adds, it never deletes.

## Install

1. Download the latest `Opentube-<version>-arm64.dmg` from [Releases](https://github.com/Helion57/opentube/releases/latest).
2. Open the dmg and drag **Opentube** into **Applications**.
3. **First launch:** Opentube isn't signed with a paid Apple developer certificate, so macOS will say it's from an unidentified developer. Right-click (or Control-click) Opentube in Applications, choose **Open**, then click **Open** again. You only need to do this once.

If macOS still refuses to open it (on newer macOS versions it may say the app "is damaged"), open Terminal and run:

```sh
xattr -dr com.apple.quarantine /Applications/Opentube.app
```

or go to **System Settings → Privacy & Security** and click **Open Anyway**.

**Requirements:** a Mac with Apple silicon (M1 or later). The download does not run on Intel Macs, but you can build from source there.

## Build from source

You need [Node.js](https://nodejs.org) 22 or later and the Xcode command line tools.

```sh
git clone https://github.com/Helion57/opentube.git
cd opentube
npm install
npm run dist        # downloads yt-dlp + ffmpeg into resources/bin, builds,
                    # and packages dist/Opentube-<version>-<arch>.dmg
```

The build is ad-hoc signed, so the first-launch steps above apply to your own build too.

### Develop

```sh
npm run dev         # hot-reloading app
npm run typecheck
npm run smoke       # live check of every YouTube feature (search, video, comments,
                    # channels, PO token, each stream client, SponsorBlock, RYD, DeArrow, yt-dlp)
```

## How it works

- **Data:** [youtubei.js](https://github.com/LuanRT/YouTube.js) talks to YouTube's InnerTube API from the Electron main process. Proof-of-origin tokens come from [BgUtils](https://github.com/LuanRT/BgUtils) running in a worker.
- **Playback:** [Shaka Player](https://github.com/shaka-project/shaka-player) plays DASH built from the stream URLs. Several stream sources are tried in order (including [yt-dlp](https://github.com/yt-dlp/yt-dlp) and an optional Invidious instance) and the one that works is remembered.
- **Extras:** [SponsorBlock](https://sponsor.ajay.app), [Return YouTube Dislike](https://returnyoutubedislike.com) and [DeArrow](https://dearrow.ajay.app) are queried with hashed video-ID prefixes.
- **Library:** one JSON file in the app's data folder. Nothing is sent anywhere.

Built with Electron, Vue and TypeScript. Inspired by [FreeTube](https://github.com/FreeTubeApp/FreeTube) and [NewPipe](https://github.com/TeamNewPipe/NewPipe).

## Feedback

Found a bug or have an idea? [Open an issue](https://github.com/Helion57/opentube/issues/new/choose). Please leave out personal information from screenshots and logs.

## Support

Opentube is free and always will be. If you'd like to leave a tip, you can send Bitcoin:

[`bc1qtrv0pkp4jknx8gcfrqwzjv2zh2de7fdrdq45hc`](bitcoin:bc1qtrv0pkp4jknx8gcfrqwzjv2zh2de7fdrdq45hc)

Please double-check the address matches before sending. Thank you!

## License

Opentube is MIT licensed, see [LICENSE](LICENSE). The app bundles yt-dlp ([Unlicense](https://github.com/yt-dlp/yt-dlp/blob/master/LICENSE)) and ffmpeg ([GPL](https://ffmpeg.org/legal.html)), which keep their own licences.
