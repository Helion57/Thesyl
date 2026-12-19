<p align="center">
  <img src="build/icon.png" width="128" alt="Thesyl logo">
</p>

<h1 align="center">Thesyl</h1>

<p align="center">
  A private YouTube client for Mac, Windows and Linux.<br>
  No Google account, no ads, no tracking. Your library stays on your computer.
</p>

<p align="center">
  <a href="https://github.com/Helion57/thesyl/releases/latest"><b>Download</b></a>
  &nbsp;·&nbsp; MIT licensed &nbsp;·&nbsp; Mac (Apple silicon), Windows and Linux
</p>

---

> **Unofficial.** Thesyl is an independent open-source project. It is not affiliated with, endorsed by, or sponsored by YouTube or Google. "YouTube" is a trademark of Google LLC.

## Features

- **No account, no ads, no tracking.** Watch, search and subscribe without signing in to Google.
- **Your library is local.** Subscriptions, history, playlists and Watch Later live in a single JSON file on your computer, which you can back up or move.
- **Subscriptions without an account.** Channel feeds come from RSS, so they load fast and nobody learns what you follow.
- **Local recommendations.** The Home feed is built on your computer from what you watch, not by a server profile.
- **SponsorBlock, Return YouTube Dislike and DeArrow** built in. Only a short hash of the video ID is sent, so those services can't see which video you're watching.
- **Downloads.** Save video or audio with the bundled yt-dlp and ffmpeg, to `~/Downloads/Thesyl` by default. yt-dlp can update itself from Settings.
- **A full player.** Theater mode, picture-in-picture, chapters, captions, playback speed, live chat, a queue, and hover previews with sound.
- **Shorts, channels, playlists, comments** and live streams.
- **Same keyboard shortcuts as YouTube**: K, J, L, F, T, I, M, C and more.
- **Import from anywhere.** Google Takeout, FreeTube, NewPipe, Invidious, OPML, or a Thesyl backup. Importing only adds, it never deletes.

## Install

Thesyl used to be called Opentube. Your existing library carries over automatically.

| System | File | Status |
| --- | --- | --- |
| Mac (Apple silicon, M1 or later) | `Thesyl-<version>-mac-arm64.dmg` | Main build |
| Windows 10/11 (64-bit) | `Thesyl-<version>-windows-x64-setup.exe` | Experimental |
| Linux (64-bit) | `Thesyl-<version>-linux-x64.AppImage` or `.deb` | Experimental |

Download from [Releases](https://github.com/Helion57/thesyl/releases/latest). None of the builds are signed with a paid certificate, so each system shows a warning the first time. It's safe to continue:

**Windows:** SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.

**Linux:** for the AppImage, right-click the file, open Properties, and allow executing as a program (or run `chmod +x Thesyl-*.AppImage`). For the `.deb`, run `sudo apt install ./Thesyl-*.deb`.

**Mac:**

1. Open the dmg and drag **Thesyl** into **Applications**.
2. **First launch:** Thesyl isn't signed with a paid Apple developer certificate, so macOS will say it's from an unidentified developer. Right-click (or Control-click) Thesyl in Applications, choose **Open**, then click **Open** again. You only need to do this once.

If macOS still refuses to open it (on newer macOS versions it may say the app "is damaged"), open Terminal and run:

```sh
xattr -dr com.apple.quarantine /Applications/Thesyl.app
```

or go to **System Settings → Privacy & Security** and click **Open Anyway**.

**Mac requirements:** Apple silicon (M1 or later). The download does not run on Intel Macs, but you can build from source there. The Windows and Linux builds are new and less tested than the Mac one, so please [report problems](https://github.com/Helion57/thesyl/issues/new/choose).

## Build from source

You need [Node.js](https://nodejs.org) 22 or later (and the Xcode command line tools on Mac).

```sh
git clone https://github.com/Helion57/thesyl.git
cd thesyl
npm install
npm run dist        # Mac: downloads yt-dlp + ffmpeg, builds, packages a .dmg in dist/
npm run dist:win    # Windows installer (run on Windows)
npm run dist:linux  # AppImage + .deb (run on Linux)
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

Found a bug or have an idea? [Open an issue](https://github.com/Helion57/thesyl/issues/new/choose). Please leave out personal information from screenshots and logs.

## Support

Thesyl is free and always will be. If you'd like to leave a tip, you can send Bitcoin:

[`bc1qtrv0pkp4jknx8gcfrqwzjv2zh2de7fdrdq45hc`](bitcoin:bc1qtrv0pkp4jknx8gcfrqwzjv2zh2de7fdrdq45hc)

Please double-check the address matches before sending. Thank you!

## License

Thesyl is MIT licensed, see [LICENSE](LICENSE). The app bundles yt-dlp ([Unlicense](https://github.com/yt-dlp/yt-dlp/blob/master/LICENSE)) and ffmpeg ([GPL](https://ffmpeg.org/legal.html)), which keep their own licences.
