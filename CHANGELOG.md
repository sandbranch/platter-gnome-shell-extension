# Changelog

## 0.3.1 (2027-01-01)

- The same as 0.3.0, in a smaller bundle: extensions.gnome.org refused that
  one for its unpacked size. The bundled themes are compressed inside
  `themes.gresource`, and Open Sans comes without its unused widths.
- `make pack` fails if the bundle is over that limit.

## 0.3.0 (2027-01-01)

- GNOME Shell 51 is supported.
- Lyrics, on a middle click, as CoverGloobus had them. They come from the
  player or from a `.lrc` or `.txt` file beside the music, and a `.lrc`
  follows the song. Nothing is looked up online.
- Four free fonts come with Platter: Bebas Neue, Open Sans, Raleway and
  Sansation. Themes that name them, or a font they stand in for, no longer
  fall back to the system font. Nothing is installed on your system.
- The preferences say which of a theme's fonts are missing, and what is
  used instead.
- Only the primary button drags the widget.
- Bulles, Cross The Line, Faenza Revisited, Glass and mH1 were marked
  non-free in their own `theme.json`, though each author's terms allow
  sharing and changing them. The label is corrected and the terms quoted.
- `tests/test-shell` runs on GNOME Shell 48, 50 and 51, and clicks, drags
  and middle-clicks the widget.
- Themes are also read from `platter/themes` under each system data
  directory, so `/usr/share/platter/themes`, where a package of extra
  themes installs them for every user. They rank after
  `~/.local/share/platter/themes` and before the bundled themes.

## 0.2.2 (2026-12-18)

- The bundled themes ship compiled into one resource file,
  `themes.gresource`, instead of 82 folders, as the extensions.gnome.org
  review asked. The theme loader reads them from there, and the size of
  the bundle is unchanged.
- Modules only the preferences window uses (import, conversion, unpacking,
  XML) moved to `prefs/`, so it is plain which process runs what.
- Fewer defensive checks on things that cannot be missing.
- New ways to install: a one-line installer on the website, and a `.deb`
  (`make deb`) that installs Platter for every user.
- `tests/test-shell` runs the packed extension, or the `.deb`, in a
  headless GNOME Shell with a stand-in music player.

## 0.2.1 (2026-12-17)

- Fixed: when an archive defeated one extractor, what it had already
  unpacked was meant to be cleared before the next one tried, and never
  was. The cleanup was handed a path where it needed a file object, failed
  quietly, and did nothing.
- SVG assets are rendered at scale with librsvg's current calls instead of
  ones it has deprecated. The pictures are byte-identical.
- The import summary in the preferences ("Installed 3 themes") is
  translatable, like the rest of the window.
- Code tidied for the extensions.gnome.org review: unused imports gone,
  comments give reasons rather than retelling old bugs, and two that were
  wrong about the shell are corrected.

## 0.2.0 (2026-11-05)

- T-tip no longer ships, and is credited to BigRZA. It was credited to Jordi
  Puigdellivol Hernandez, who committed it to CoverGloobus 1.7, and shipped as
  GPL-3.0 on that basis. But BigRZA posted it on DeviantArt the day before, as
  "ToolTip for CoverGloobus", under CC BY-NC 3.0, and a theme's own stated
  terms are not overridden by being bundled in the tarball. Non-commercial
  terms are the reason Platter's other NC themes sit outside the release too.
  It is still listed in `docs/credits.md` with a link to BigRZA's page.
- Eighteen more themes, 73 in all. Six are the skins bundled with coverz
  0.8.6, mickyz's later cover app, which is GPL v3 or later; the rest carry
  their permission in their own files: LGD-N12 and AMANA2music are CC BY-SA
  3.0, and Ambiance, Simple (alezzacreative) and gabriela2400's Mini and
  Plastic Beach, four variants each, say "free to distribute, mod and such as
  long as you accredit it back".
- Nine more after that, 82 in all. theconso's Clips, Round, Last.fm and
  Last.fm 2, and leonardomdq's Jet LP, Plastico and SnowCover Pro, whose pages
  say "If you use this skin, please give some credit!", the basis TrickLine
  already ships on; and coverz's Retro and Sticked, which needed the next two.
- Text layers take `format`, several fields in one line such as
  `"%artist - %title"`, or a fixed caption. `bind` stays, as the fallback for
  anything that reads the format without it.
- Images and covers take `rotate`, in degrees clockwise about the layer's
  centre, so a coverz cover can lean on its record or sit square in a
  taped-down frame.
- `docs/credits.md` lists every theme found, 263 of them, and each author now
  links to their own gallery: every link in the list of people used to point at
  `deviantart.com/www`.
- Fixed: `mask` is now painted. A theme that cuts its cover to a shape (Bulles
  to a circle, mH1 to a disc, DRK to a fade) was drawing the whole square
  cover instead, spilling past the frame the theme had drawn around it.
  St has no equivalent of the DEST_IN composite CoverGloobus did in cairo, so
  the cut is made to the pixels before St sees them: the cover is scaled to the
  layer, the mask's alpha becomes the cover's, and the result is cached in
  `~/.cache/platter/masked` and handed to `background-image` like any other
  asset. A coverz mask works the other way round, erasing where it is opaque, so
  the coverz themes had theirs inverted when they were converted.
- Fixed: a cover cut to a mask showed a faint square around it. The
  stylesheet tints the artwork box to mark where a missing cover goes, and a
  square cover hid it; a round one left it showing in the corners. The tint
  now goes when a cover arrives.
- A theme that cannot be found, because it has left the bundle or lives in an
  extra directory that is not there today, now shows the default theme instead
  of nothing. The setting is left alone, so the chosen theme returns when it
  can be found again.
- Fixed: two widgets could end up on screen. Changing the theme and the scale
  together started two rebuilds, and the one that finished last added its
  widget beside the other's rather than replacing it. Only the latest rebuild
  now draws.
- Fixed: player discovery, and the D-Bus calls behind it, could answer after
  the extension was disabled and start a once-a-second poll nothing would ever
  stop. They are now cancelled when the extension goes.
- A drag in progress when the widget is rebuilt no longer leaves the pointer
  grabbed.
- While playing, the widget no longer re-cuts and restyles the cover and
  buttons every second along with the seekbar, only when the track or the
  playing state changes.
- Importing no longer follows symbolic links inside a theme. An archive
  with a folder linked to itself installed some forty copies of its theme or
  never finished, and a file linked to somewhere else on the computer was
  copied into the themes folder along with the theme.
- Importing no longer freezes the preferences window: archives unpack in the
  background, and "Converting…" now actually shows while they do.
- An import that leaves a read-only folder in its temporary copy no longer
  leaves the whole copy behind, and a tool that fails partway through
  unpacking no longer leaves its half for the next tool to trip over.
- A `skin.xml` with a comment that is never closed is now repaired or
  refused, rather than quietly losing everything after the comment. A
  character reference beyond Unicode no longer fails the whole theme.
- Buttons now work in desktop placement too, not only floating. The cause
  turned out not to be GNOME Shell, which does deliver clicks behind the
  windows, but a desktop icons extension: Desktop Icons NG, which Ubuntu runs
  by default, covers the desktop with a transparent window of its own, and
  that window took every click meant for the widget. When such a window is
  there, the widget now sits directly above it, still below every ordinary
  window, and moves back above it whenever the window stack changes. Where
  the widget overlaps desktop icons, it is now drawn over them.
- Fixed: opening the preferences switched the widget to the first theme in
  the list. Filling the theme list selects its first entry, and that was
  saved as if it had been chosen, before the theme in use was selected.
  Typing in the extra theme directory field, or importing a theme, did the
  same. The list now shows the theme in use and saves only what is picked.
- Seekbars can be clicked to jump through the track, and dragged, showing
  where they will land until let go. Bars a pixel or two thick take clicks a
  little either side of themselves, so they can actually be hit.
- Seekbars draw their thumb, the knob that marks the position, and vertical
  seekbars draw at all: they fill from the bottom, as in CoverGloobus 1.7,
  and were a static line before. Seven shipped themes have a thumb, among
  them glass, ICS, mH1 and badchoice-3, whose upright bar turns out to be a
  seekbar and not the volume control it was taken for: 1.7 binds every
  seekbar to the track's position.
- The `mute` button action works: it sets the player's volume to nothing,
  and a second press puts it back.
- `platter-port --list` honours `--out` wherever it appears, lists the rest
  of a folder when one theme in it will not read, and the tool now works from
  a path with a space in it.

## 0.1.1 (2026-08-24)

- Fixed: a player started after login was never noticed, so Platter stayed
  empty until the extension was reloaded. The D-Bus match rule watching for
  players joining the bus was given the MPRIS prefix with its trailing dot,
  which `arg0namespace` reads as asking for names under
  `org.mpris.MediaPlayer2.` rather than for the players themselves, so no
  name-owner change ever arrived. Only players already running when the
  extension started were ever seen.
- A player whose bus name passes straight from one owner to the next (a player
  restarted quickly) is now rebuilt rather than left holding dead proxies.

## 0.1.0 (2026-08-24)

First release.

- A desktop widget that follows any MPRIS2 player, drawn from a theme rather
  than a fixed design. Sits behind windows like the original CoverGloobus, or
  floats above them.
- Twenty-six restored CoverGloobus and NowPlaying themes, with their authors
  and licences recorded in `THEMES.md`, each with a preview in the theme
  picker.
- A theme converter, in the preferences window and on the command line, that
  reads original `skin.xml` themes (folders, archives, nested archives, and
  packs holding several themes at once) and installs them to
  `~/.local/share/platter/themes`. Themes already in Platter's format are
  copied rather than reconverted.
- An extra theme directory setting, so a collection kept elsewhere can be read
  where it sits.
- Preferences for placement, monitor, anchor corner, scale, opacity, and which
  player to follow.
- `docs/making-themes.md`, a guide to writing and porting themes.
- Scale-aware rendering: layer geometry and font sizes are multiplied by
  `scale` and assets are rasterised at that target size (SVGs rendered
  directly via Rsvg/cairo instead of upscaled from a native-size raster, PNGs
  resampled once instead of twice) rather than stretching the whole widget
  as a Clutter actor transform.
- `rating` layers draw their stars, text `shadow` is painted, and button
  `pressed` states are used when a theme declares them.

### Known gaps

`reflect`, `valign` and scrolling text are carried through conversion
and stored, but not painted. `docs/making-themes.md` lists them so nobody
wastes an evening on one.

### Later

**Other now-playing apps of the same era**: Bowtie, CD Art Display, Rainmeter,
whose skins were widely cross-ported with CoverGloobus's. The format was
designed not to preclude it.

### Theme ideas

- **Torn newspaper clipping.** A scrap of newsprint pinned to the desktop:
  uneven torn edges, a drop shadow, faded text, and the album art run in as
  the photo.
- **Wooden CD shelf.** A wooden shelf holding a stack of CDs seen from the
  back, with one case tilted at an angle so its cover shows through, and a
  string of stars hanging above the shelf.
- **Realistic boombox.** A small, realistic boombox player. Look not decided
  yet.
- **Torn hole in the desktop.** A torn hole in the desktop wallpaper, with the
  album art visible through it and a shadow cast by the torn edges falling
  across the art.
- **Old-style LP player.** A record player with a wooden front, the album art
  on the spinning disk, and controls on the front.
- **Hanging photo note.** A polaroid-style photo note, showing the album art,
  hanging from a piece of string attached at the top of the screen.
