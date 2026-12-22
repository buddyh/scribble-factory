# Printing

There are two ways to print a finished page.

- **Through the server.** When the server can see a printer (`lpstat`), the
  button reads **Print on <printer>** and sends the job through CUPS.
- **From the device.** With no printer on the server, **Print** opens the
  browser's print dialog. The print stylesheet drops the UI and prints only the
  artwork on one portrait US Letter page with a 12 mm margin. "Print from this
  device instead" offers the same dialog when a server printer exists.

## Printing through the server

Server printing exists because iOS Safari re-renders the page its own way and
largely ignores the print stylesheet: you get the web page with its furniture
instead of a full-bleed colouring page. Going through CUPS skips the dialog
entirely. Tap Print on a phone and the sheet comes out of the printer down the
hall.

Every job carries the same IPP options (`PRINT_OPTIONS` in
`server/src/printer.ts`): `media=Letter`, `print-color-mode=monochrome`,
`sides=one-sided`, `print-quality=4` and `orientation-requested=3`. These are IPP
names rather than PPD names on purpose. An AirPrint queue silently dropped
`Duplex=None`, so the printer's own 2-sided default won. No `fit-to-page` is
sent, because the server already lays the drawing out on the page (see below).

Set `PRINTER_NAME` to pin a queue, or leave it unset to follow the system
default. Printing has its own caps (`MAX_PRINTS_PER_HOUR`, `MAX_PRINTS_PER_DAY`)
because paper and toner run out too. The queue name is validated against the live
`lpstat` list and the command runs without a shell, so nothing from a request can
reach the command line.

**The page that reaches the printer is not the file the model returned.** The
models emit full-colour rasters around 1800x2400 — 1.5-3.5 MB of 24-bit sRGB for
a drawing that is black lines on white paper. Sent as-is, a laser has to take
that in and rasterise it as a full-page contone photo *on the colour path*, which
parks it on "Receiving data" for a minute or two per page. Gemini makes it worse
by returning JPEG, whose "white" measures around 254 — enough that the printer
lays a faint wash of toner across the entire sheet instead of skipping the blank
areas.

## Why the printer gets a PDF, not an image

An AirPrint printer's PPD lists the formats it takes directly, each with a cost.
On a Brother HL-L3280CDW:

| Format | Cost | Cap |
|---|---|---|
| `image/urf` | 10 | — |
| `image/jpeg` | 0 (passthrough) | 16 MB |
| `application/pdf` | 0 (passthrough) | 64 MB |

PNG is not on that list, so CUPS has to rasterise it *on the Mac* into a
full-page 600 DPI URF bitmap before sending. Measured: a 256 KB PNG became an
**8.2 MB URF stream**, and that is what crawled over Wi-Fi while the panel said
"Receiving data".

A PDF is passed through byte for byte and the printer rasterises internally,
which is what its hardware is for. So the server renders the original image as a
1-bit, 600 DPI black-and-white bitmap (greyscale, white point clamped so the
background is a true white), fits it inside a half-inch margin on a US Letter
page (turned for landscape drawings), wraps it in a PDF and hands `lp` that.
Measured: **16x less data across the wire**, and the layout is exact rather than
left to the printer to guess. The PDF is cached under `data/print/`.

Separately, `GET /api/pages/:id/print`, which the browser print path uses,
serves a derived copy: greyscale (no colour to begin with, and it
puts a mono printer back on its fast path), white point clamped so the background
is a true 255, and resized to 1700px on the long edge — still about 200 DPI on
Letter. Measured on real pages that is **4-6x less data**, with the line work
unchanged. `/thumb` does the same at 520px, taking a ten-page gallery from
17.5 MB to 567 KB.

Copies are rendered once and cached under `data/print/` and `data/thumb/`, and
are deleted along with the page. If the optimiser ever fails, the endpoint falls
back to the original rather than blocking the print.
