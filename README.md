# Origin Point

**Version 0.10.0-field.** Origin Point is a training and education notebook for learning how bloodstain measurements become an estimated area of origin. It is not courtroom evidence, and it is not offered as an expert opinion.

| | |
| --- | --- |
| What it is | A training notebook for measuring and documenting bloodstains, and for estimating a region of origin |
| What it is not | Not courtroom evidence, not a weapon identifier, not a person identifier, and not a decision about why a pattern exists |
| Bundle id | `com.orbitalforge.plumblinefield` |
| Sample report | [docs/plumbline-sample.pdf](docs/plumbline-sample.pdf) |
| Room | [screenshots/origin-3d.png](screenshots/origin-3d.png) |
| Flat drawing | [screenshots/origin-2d.png](screenshots/origin-2d.png) |
| Phone width | [screenshots/origin-3d-mobile.png](screenshots/origin-3d-mobile.png) |
| Custody | [screenshots/custody.png](screenshots/custody.png) |
| Review packet | [docs/review-brief.md](docs/review-brief.md) |

Run it from this folder with `npm install`, then `npm run dev`. Create a passphrase on the first screen. Cases stay in that browser, encrypted. Open **training sandbox**, then **Origin**, to see the room. Training cannot be exported. A real case can download a PDF and a data package from **More → Export**. The PDF repeats the same limit as the notebook: a record of measurements, not a finding for court.

If the browser or the phone WebView cannot start WebGL, or the graphics context is lost, the same measurements are drawn as a flat plan and elevation, with a short notice. A tap on a wall, the floor, or the ceiling sets a stain position.

The same-model check (More → Check) throws stains with this app’s own equations from the published 63.7 cm height. A tight drag miss there is a consistency check. It is not the Laan laboratory residual, and the open image sets have not been fitted.

This copy runs in the browser. It is not an Xcode project, and it cannot use ARKit, LiDAR, Face ID, or the Secure Enclave. Positions are tape measurements or a tap on the wall model. The passphrase encrypts the notebook in the browser. The export is hashed, not signed with an agency certificate.

## What this notebook will not claim

These are the same limits as **More → Limits**:

- It does not identify a weapon, a suspect, a hand, or any trait of an attacker.
- It does not decide why a pattern exists. A pattern label is stored only when the examiner picks one, with that name attached.
- It does not produce a probability that an event happened. The shaded region is the central 95% of refits under the uncertainties that were entered.
- Strings ignore gravity and drag and tend to place the source too high. A curved path appears only when a drop diameter was measured. Parallel strings do not converge, and the notebook says so instead of printing a number.
- Positions are tape or a tap on the model. There is no ARKit and no LiDAR in this copy.
- Training cases cannot be exported. An export is hashed, not signed with an agency certificate.

Use it to practice the measurement, the string, and the difference gravity and drag make. Do not carry a picture from this notebook into a report of what happened.

## What an examiner does

1. Create a case: number, agency, address, name, badge. The time is the device clock.
2. Photograph a stain with a scale in frame. Mark a known distance and confirm it. The app will not measure a photo without that confirmation. The stored bytes are hashed and never drawn on.
3. Fit an ellipse to the stain body, excluding the tail. Width greater than length is refused. Angle is sin α = W/L, from the surface.
4. Enter the tape position, or tap the wall. Floor and ceiling stains are documented. Origin paths are computed for confirmed wall stains only.
5. Enter a drop diameter only if it was measured. Curved paths (gravity, and gravity plus drag) appear only then. Otherwise the notebook shows strings and says why.
6. Read a region: the central 95% of refits under the uncertainties you entered. Not a single point, and not a probability that an event happened.

A pattern label is stored only when the examiner picks one, with that name attached.

## The model

- Spread and speed: Laan et al., Phys. Rev. Applied 2, 044018 (2014), A = 1.24.
- Flight: gravity plus Schiller–Naumann drag on a sphere. This is not the Wilhelm and Jermy drag model in the 2015 supplement.
- Strings ignore gravity and drag. Laan et al., Scientific Reports 5, 11461 (2015), found them about 27 cm high on the worked pattern, and as much as about 45 cm high.
- The shaded cloud is a sensitivity check. Attinger et al., Forensic Science International 298 (2019), is cited because a stated high-probability region can still miss the known origin.
- Hicklin et al., Forensic Science International 325, 110856 (2021): where the cause was known, 11.2% of analyst classifications were wrong. That is why this app does not classify.

The validation screen reruns stains thrown by these same equations. A small miss there is a consistency check. The open sets (61 beating spatters, 68 gunshot backspatters) have not been fitted.

## Integrity

Every change appends to a hash chain (who, what, when, before, after). Photos are SHA-256 hashed at capture. Training cases cannot be exported. Casework export is a JSON package with the measurements, the log, the hashes, and the photo bytes.

## Tests

`src/lib/field/field.test.ts` covers the angle, the scale, the audit chain, the time-reversal check, the string-versus-drag comparison on the synthetic bench, the NaN guards, the centimetre round trip, custody on the hash chain, the PDF, and the flat drawing.

Version 0.10.0-field. See [CHANGELOG.md](CHANGELOG.md).

## Privacy labels for the App Store

Answer **Data Not Collected**. The notebook does not have an account, analytics, or a server.

| Prompt | Answer |
| --- | --- |
| Contact info, health, financial, identifiers, purchases, browsing, search, diagnostics, usage data | Not collected |
| Photos and videos | Not collected by the developer. A photograph stays on the device until the examiner exports it |
| Precise location | Not collected by the developer. A fix is stored only after the examiner taps Attach location, and it stays on the device |
| Tracking | No |
| Data linked to identity | No |
| Data used to track | No |

Face ID is used only to unlock the notebook on the installed app. The purpose string is local authentication, not identification of a person in a case.

## Shipping to the App Store without a Mac

The browser notebook is not the App Store binary. A signed iOS build needs Apple’s tools. Codemagic supplies those. This repo has no Apple secrets.

1. Apple Developer account. Create an App Store Connect app with bundle id `com.orbitalforge.plumblinefield`.
2. Create an App Store Connect API key. Download the `.p8` once.
3. In Codemagic, add this repository and set environment variables (mark the key as secret):
   - `APPLE_TEAM_ID`
   - `APP_STORE_CONNECT_KEY_IDENTIFIER`
   - `APP_STORE_CONNECT_ISSUER_ID`
   - `APP_STORE_CONNECT_PRIVATE_KEY` (the contents of the `.p8`)
4. Connect the Apple Developer portal integration in Codemagic so the `testflight` workflow can fetch a distribution certificate and profile for `com.orbitalforge.plumblinefield`.
5. Run the `testflight` workflow in [codemagic.yaml](codemagic.yaml). It builds the static web bundle, adds the iOS project, signs it, and uploads to TestFlight.
6. Run `unsigned` first if you want an unsigned iOS archive and an Android `.aab` without a signing key.

The installed app stores the encrypted notebook with the Filesystem plugin and the passphrase in the iOS Keychain or Android Keystore. The browser keeps the passphrase for the session and the ciphertext in local storage. Camera, share, and location use the phone plugins when the app is installed, and the browser equivalents here. Face ID does nothing in this preview.

There is still no ARKit, no LiDAR, and no agency signature on the PDF. Positions are tape or a tap on the model. The app does not identify a weapon, a person, or the cause of a pattern, and it is not courtroom evidence.
