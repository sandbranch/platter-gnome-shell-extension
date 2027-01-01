# Platter

<p align="center"><a href="https://sandbranch.github.io/platter-gnome-shell-extension/"><img src="docs/assets/screenshots/site-desk.jpg" width="720" alt="Platter drawing the Jesse theme on a butterfly wallpaper, with its preferences window open beside it and a music strip along the bottom"></a></p>
<p align="center"><sub>The desktop at the top of the <a href="https://sandbranch.github.io/platter-gnome-shell-extension/">website</a>, which draws the real themes in your browser. Try a few there.</sub></p>

**A GNOME Shell extension that draws the cover, title and artist of the song
you're playing onto your wallpaper, behind your windows.**

Around 2010 there was a little Linux app called **CoverGloobus** that did
exactly this, and people made hundreds of skins for it. Its development
stopped long ago. Platter does the same job
inside GNOME Shell, and comes with 82 themes: nearly all of them those old
skins, restored, plus a couple written from scratch.

It is **GNOME Shell only**: there is no KDE, Xfce or standalone version.

**[→ Come look at the themes](https://sandbranch.github.io/platter-gnome-shell-extension/#themes)**

## Get it

Platter needs GNOME Shell 48, 49, 50 or 51, and installs from here: it isn't on
extensions.gnome.org. Whichever way you pick, **log out and back in**
afterwards, because GNOME Shell only picks up new extensions when you log in.

### One line in a terminal

```
curl -fsSL https://sandbranch.github.io/platter-gnome-shell-extension/install.sh | sh
```

It downloads the newest release zip from GitHub, installs it into your home
folder with `gnome-extensions`, and turns it on. No password needed, since
nothing goes outside your home folder. Running the same line again updates
it. The script is [docs/install.sh](docs/install.sh) if you want to
read it first.

### A .deb for Ubuntu and Debian

Download `gnome-shell-extension-platter_…_all.deb` from the [latest
release](https://github.com/sandbranch/platter-gnome-shell-extension/releases/latest)
and open it with your software installer, or run:

```
sudo apt install ./gnome-shell-extension-platter_*_all.deb
```

That installs Platter for every user on the computer. After logging back in,
turn it on in the **Extensions** app. To build the package yourself:
`make deb`.

### By hand, from the release zip

1. Download the `.shell-extension.zip` file from the [latest
   release](https://github.com/sandbranch/platter-gnome-shell-extension/releases/latest).
   Leave it zipped.
2. Open a terminal in the folder you saved it to (usually **Downloads**:
   right-click inside it in Files and pick **Open in Terminal**), and run:

   ```
   gnome-extensions install --force platter-*.shell-extension.zip
   ```

3. **Log out and back in.** Everyone forgets this exactly one time.
4. Turn Platter on, either in the **Extensions** app or with:

   ```
   gnome-extensions enable platter@sandbranch.github.io
   ```

Whichever way you install it, pick a theme in Platter's preferences (the
gear next to it in **Extensions**, or
`gnome-extensions prefs platter@sandbranch.github.io`) and start some music.
Updating keeps your settings and imported themes.

### From source

If you'd rather build it yourself, or want what's on `main` before it's
released, you need `git` and `make` (on Ubuntu or Debian:
`sudo apt install git make`). Then:

```
git clone https://github.com/sandbranch/platter-gnome-shell-extension.git
cd platter-gnome-shell-extension
make install
```

and carry on from step 3 of the zip steps. To update later, `git pull` and
`make install` again, then log out and back in.


## Pick a look

Open **Preferences**, pick a theme, and it's on your desktop. That's the whole
interaction: no config files, no restart.

Got an old CoverGloobus or NowPlaying skin sitting around from way back? Feed
it to Platter and it just works: **Preferences → Theme → Add a theme**, point
it at the file, done. Whatever it looked like then is what it looks like now.

<p align="center">
<img src="extension/themes/cross-the-line/screenshot.png" width="260" alt="Cross The Line theme">
&nbsp;
<img src="extension/themes/coversutra/screenshot.png" width="260" alt="Coversutra theme">
&nbsp;
<img src="extension/themes/jesse/screenshot.png" width="260" alt="Jesse theme">
</p>

Platter ships with **82 themes**, and the [full gallery is on the
website](https://sandbranch.github.io/platter-gnome-shell-extension/#themes).
Go look before you go hunting for more, there's a good chance your favourite
one from a decade ago is already sitting in there. Everything else this
project has tracked down (181 more skins, most of them still alive on the
DeviantArt pages people posted them to years ago) is credited in
[docs/credits.md](docs/credits.md), along with the honest explanation of why
not every last one of them made it into the box.

## Lyrics

**Middle-click the widget** to show the lyrics, the way CoverGloobus did, and
again to put them away. They come from the player, if it passes them on, or
from a `.lrc` or `.txt` file with the same name beside the music file. A
`.lrc` file follows the song line by line. Platter never looks anything up
online.

## Fonts

Themes were designed around particular fonts. Platter brings four free ones
with it (Bebas Neue, Open Sans, Raleway and Sansation), which covers what many
themes ask for or comes close to it. Where a theme still wants something you
don't have, the preferences say so, and [docs/fonts.md](docs/fonts.md) says
where to get it.

## Make your own

A theme is nothing more than a folder: a `theme.json` describing where things
go, and a handful of pictures. No build tools, no compiling, nothing to
install: drop the folder in `~/.local/share/platter/themes/` and it shows up.

[docs/making-themes.md](docs/making-themes.md) walks through building one from
nothing, with a worked example. `gloobus-plain-simple` and `platter-anno` are
both real shipped themes built entirely by hand, so either is a fine one to
copy and start messing with.

## Licence

The extension itself is **GPL-2.0-or-later**. See [LICENSE](LICENSE).

The themes are each their own author's work, under whatever terms that person
actually set. The full, honest accounting is in
[docs/credits.md](docs/credits.md). If one of them is yours and you'd rather
it weren't here, open an issue and it's gone that day.
