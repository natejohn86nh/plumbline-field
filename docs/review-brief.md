# Plumbline: Origin Point — brief for an independent review

Note, version 0.10.0-field: the notebook now has a room view, chain of custody, an on-device PDF, and an audit hash chain. Plumbline is the brand. Origin Point is this tool. Plumbline: Origin Point is a training and education tool. It is not courtroom evidence. The limits below still hold. It does not identify a weapon, a person, or a cause. The open image sets are still not fitted.

Please review this as a senior bloodstain pattern analyst for a large police department crime laboratory, sitting on the validation committee. The question is whether this tool could be used on casework, even as a check. Do not be polite. Do not treat the copy as evidence that the math was validated.

## What it is

Plumbline: Origin Point is a browser physics bench used for training. It is not a scanner, not a photograph tool, and not a model trained on crime scenes. A person enters stain width, length, direction, and (sometimes) drop diameter. The app estimates impact angle and speed, flies the drop backward, and compares three paths: a straight string, gravity only, and gravity plus drag. A 3D view shows those paths and can play the drops. The drops are not a person and not a weapon.

The author has said it is not certified casework and must not name a person, a hand, or a weapon.

## What the arithmetic actually is

- Impact angle from sin α = W/L, α measured from the wall.
- Speed from the Laan et al. 2014 spread relation: β = Dmax/D0 = Re^(1/5) × √P / (1.24 + √P), P = We × Re^(−2/5). Minor-axis width is used as the spread diameter.
- Flight is Newton’s second law with gravity and Schiller–Naumann drag on a sphere in still air. This is not the Wilhelm and Jermy drag calibration used in the Laan et al. 2015 supplement. The code says so.
- Blood properties are fixed so a 2 mm drop at 4 m/s gives Weber 562 and Reynolds 1688. Density 1050 kg/m³. No measured hematocrit, no temperature, no surface.
- If diameter is “known,” it is taken from the stain record and jittered by 4%. If unknown, each sample draws a diameter from 1.1–3.2 mm, and the nominal speed uses 2 mm.
- The cloud is a refit under measurement noise. It is not a 99% probability volume.
- The demonstration patterns are synthetic. They were thrown with these same equations. A small miss on those patterns is a consistency check, not a laboratory error rate.

## Numbers the app cites, and does not recompute

- Laan et al., Scientific Reports 5, 11461 (2015): 8 impact patterns, source 1.00 m from the wall. String height on the worked pattern 91.1 cm against a true 63.7 cm (27.4 cm high). Their gravity-and-drag height 58.5 cm (5.2 cm low). Strings can be high by as much as about 45 cm. Their conclusion was roughly four times closer once gravity and drag were included. Volume in that study came from a 3D scan of the dried stain.
- Attinger et al., Forensic Science International 298, 323 (2019): reported errors under 10 cm on eight patterns; the known origin was not always inside the stated 99% region.
- Hicklin et al., Forensic Science International 325, 110856 (2021): 75 analysts, 192 patterns; 11.2% of classification responses wrong where the cause was known (1,303 of 11,634; interval 10.6–11.8%); 7.8% contradictions.
- National Academy of Sciences, Strengthening Forensic Science in the United States (2009).

## Published data listed, and not used stain by stain

- Attinger et al., Data in Brief 18, 648–654 (2018): 61 beating spatters with a measured origin.
- Attinger et al., Data in Brief 22, 269–278 (2019): 68 gunshot backspatters.
- Siu et al., Journal of Forensic Sciences 62, 1166–1179 (2017): 72 patterns, more than 490,000 stains. Mean gunshot stain size at most about 30% smaller than blunt impact; spatial density as much as about 400% higher. Not an identification.
- Attinger, Forensic Science International 298, 97–105 (2019): more than 5 million trajectories, for how far a stain could travel, not proof of where it came from.

Police reports and case photographs were not used. No open-set image has been ellipse-fitted and scored in this app.

## What a case file would still lack

One flat wall. No photograph. No scale in the scene. No absorbing surface. No chain of custody. No named examiner. No audit log. No accredited method. Pattern type is not classified by the software, which is deliberate, because the 11.2% figure is the reason.

## The decision asked of you

1. Would you allow this on a case, even as a check beside strings? Yes or no, and for what limited use, if any.
2. Where would an investigator be misled by the picture or the fitted point?
3. What, specifically, would have to be measured and published before you would reopen that decision?

Do not upgrade a consistency check into a laboratory error rate. Do not treat a possible flight path as the path a person took.
