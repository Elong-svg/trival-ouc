# Lucide icons

`lucide.svg` contains a subset of [Lucide 1.91.0](https://github.com/lucide-icons/lucide/tree/bc3f40176b3c9a1a1a926652a1c4de414d8d6356/icons). The sprite wraps the upstream geometry in named SVG symbols and keeps the original viewBox and stroke attributes. See `LICENSE` for the Lucide ISC license and the Feather MIT license.

The `circle-help` and `waves` symbols use the official aliases for `circle-question-mark` and `waves-horizontal`.

Run `python scripts/update_lucide_icons.py` from the repository root to regenerate the sprite and license from the pinned upstream commit. The build and application use the checked-in files and can serve them without reaching GitHub or a CDN.
