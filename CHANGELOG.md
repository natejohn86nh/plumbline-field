# Changelog

## 0.10.0-field

- The origin view draws the room: 20 cm grid, wall, floor, ceiling, stains (drawn 8×), strings, gravity, and gravity plus drag, plus the central 95% region. Front, side, top, and orbit. If WebGL is missing, the same measurements are a flat drawing, and that drawing can be opened on purpose.
- A tap on a surface sets the stain and opens Place. Dragging the view does not.
- Parallel strings, and a single stain, no longer produce NaN. The notebook says the lines do not converge.
- Place refuses an empty tape reading. Centimetres round-trip into the export.
- A PDF report is built on the device. Training cases still cannot be exported.
- Chain of custody: who released, who received, when, why, how, and notes. Each line is in the hash chain, the export, and the PDF.
- Capacitor shell for iOS and Android, offline cache, app icons, and a Codemagic file that can upload a signed build to TestFlight. No Apple secrets are in the repo.
- Privacy page. The passphrase stays in the session in the browser. The installed app can keep it in the Keychain or Keystore.
- The Check screen is unchanged: a same-model drag height within 2 cm of 63.7 cm, beside the published Laan numbers. It is not their laboratory residual.
