# Karaoke party

Run a karaoke party at home with a computer, a second screen and YouTube. Guests pick songs on their phones, you run the queue on the computer, and the second screen plays the video with the next singers along the bottom.

- **Phones:** guests scan a QR code, search, and add a song with their names. They can see the whole queue. There is no app to install and nothing to sign up for.
- **Host page:** drag songs to reorder them, spread out people who added several, pause, skip, or take a break.
- **Big screen:** a countdown announces the next singer, then the video plays on the real YouTube site. The QR code for adding songs stays on the left side the whole time.
- **Song list:** about 2,100 karaoke songs with links are included, with sections for Disney, Hamilton, The Greatest Showman and New Year's. Guests can also search all of YouTube.

## What you need

- A Windows, Mac or Linux computer with a second screen or TV. It has been tested only on Windows 11.
- Google Chrome.
- [Node.js](https://nodejs.org) 22.9 or newer.
- Wi-Fi that the computer and the phones share.

The app does not skip ads. If you want fewer of them, use a Chrome profile signed in to a YouTube Premium account. Premium Lite can still show ads on music.

## First-time setup

**1. Download the app.** Click **Code**, then **Download ZIP** at the top of this page and unzip it somewhere permanent. Or use git:

```
git clone https://github.com/thytoeung/karaoke-party.git
```

**2. Start it.** On Windows, double-click **Start Karaoke**. The first start also downloads the few packages it needs. On a Mac or Linux, run this in the folder, then open http://localhost:5050/host in Chrome:

```
npm install
npm start
```

If Windows asks about network access for Node.js, allow it on **private networks**, or phones will not be able to connect.

**3. Add the Chrome extension.** It plays songs on the second screen and shows who is up next.

1. In Chrome, open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension` folder inside this folder.
4. Reload the host page. The yellow warning about the extension should be gone.

Use the Chrome profile you will use at the party.

**4. Get a free YouTube search key (recommended).** Without it, searches use an unofficial method that YouTube can block.

1. Go to https://console.cloud.google.com and create a project.
2. Search for **YouTube Data API v3** and click **Enable**.
3. Open **Credentials**, then **Create credentials**, then **API key**. If asked, restrict it to YouTube Data API v3.
4. Make a copy of `.env.example` named `.env` and paste the key after `YOUTUBE_API_KEY=`.
5. Close the app and start it again.

Keep the key to yourself. Git ignores the `.env` file, so it is not uploaded.

**5. Rehearse before the party.** Add songs from a phone and let at least two play to the end.

## On the night

1. Set the computer to **extend** the display, not duplicate it. On Windows, press Windows key + P.
2. Start the app as in step 2 above. Keep its window open; closing it stops the app.
3. On the host page, click **Open big screen**. It goes to the second screen by itself.
4. Guests join your home Wi-Fi and scan the code. A guest network usually will not work, because it keeps phones away from your computer.
5. Click **Start the show**.

## Running the queue

- Drag songs to reorder them. **Next** moves one to the front.
- **Take turns** spreads out people who added several songs. "Back to back" marks the same name twice in a row.
- **Take a break** lets the current song finish, then waits for you.
- **Countdown before each song** starts at 120 seconds (2 minutes). Type any number from 3 to 600. If a countdown is running, it starts again at the new length. **Play now** skips the rest of it.
- Tick **Always pause after a song** to stop songs following on by themselves. The big screen shows who is next, and nothing starts until you click **Play now** or **Start countdown**.
- Untick **Guests can add songs** to close sign-ups.
- The queue is saved, so you can restart the app without losing it.

## Your song list

Click **Edit song list** on the host page to add, rename, remove or move songs between sections. To add one, search or paste a YouTube link, then click **Find on YouTube**. Type a new section name to create it.

Songs that guests find on YouTube are kept in the list as they add them, in a section called **Added by guests**. If you remove one, it stays removed even if a guest picks it again.

Your changes are in `data/catalog.custom.json`. `npm run catalog` rebuilds the original list and leaves your changes alone. You should not need it before the party.

## If something goes wrong

| Problem | Try this |
| --- | --- |
| Phones cannot open the page | Check they are on the main home Wi-Fi, not cellular or a guest network. |
| The big screen says to click the video | Click it once. To stop it happening, open `chrome://settings/content/sound` and add `https://www.youtube.com` under "Allowed to play sound". |
| The up-next bar or the QR code is missing over a video | Reload the extension on `chrome://extensions`, close the big screen, and open it again. |
| Two different Chrome profiles are open | The extension only works in the profile where you added it. |
| A song will not play | The app skips it after a few seconds and tells you. Ask the singer to pick another version. |

## Good to know

- **Use it only on a home network you trust.** Anyone on the Wi-Fi can open the guest page and add songs. The host page opens only on the computer running the app.
- **What it stores:** the queue, names, played songs and searches are kept in the `data` folder on your computer. Searches go to YouTube.
- **Port:** the app uses port 5050, and the extension expects that number.

## How it works

Popular karaoke channels block their videos from playing inside other sites. So instead of an embedded player, the big screen opens the normal YouTube page, and the extension adds the strip at the bottom and the QR code on the left, and tells the app when a song ends. It only touches the big-screen tab.

| Folder | What is in it |
| --- | --- |
| `server.js`, `lib/` | The local server, queue, song list and YouTube search |
| `public/` | The phone, host and big-screen pages |
| `extension/` | The Chrome extension |
| `scripts/` | The tool that builds the song list |
| `test/` | Tests; run them with `npm test` |

This project is not affiliated with YouTube or any karaoke channel. The song list holds only titles and links, not music.

## License

[MIT](LICENSE). You can use, change and share this code, as long as you keep the license notice.
