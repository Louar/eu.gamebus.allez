# Motion tracker evaluation

**All 16 movements have synthetic landmark replay coverage. The tracker is not validated as an accurate general-purpose rep counter.** Counts depend on exercise, camera angle and provider. The latest results below supersede earlier measurements on the same footage.

## Jack and hold verification

The named `jumping-jack` check covers the same filmed 3 s window that previously scored **0/3 on both models**. Both now score **3/3** at 0.91, 1.81 and 2.71 s, with no tracking loss or front-jack credit. The athlete's wrists did not consistently reach the old height cutoff. The overhead rule now also recognizes a bilateral bent-arm sweep (elbows out, wrists above the shoulders and above the elbows) with the feet wide. Returning to a confirmed closed stance is still required: the fourth, unfinished opening gets no credit.

The named `front-jack` check uses [Lonero's independent anatomical animation](https://lonero.app/exercises/hand-raise-front-jumping-jack). Both models counted its one complete forward-arm rep (Full at 2.31 s, Thunder at 2.21 s), no overhead reps, and no lost frames out of 30. This is a positive check through the production pose models, **not verification on a human performer**. To check a human recording without uploading it, visually count only complete feet-together / wide-feet-and-arms-forward / feet-together cycles, then run `node scripts/check-providers.mjs /path/to/clip.webm front-jack --expect-reps 3 --assert-counts` (replace 3 with the visual count; use a clip no longer than 60 s). The same recording must earn zero overhead jacks.

Run the named checks with `npm run test:providers -- --case CASE --assert-counts`. Hold references compare the **longest uninterrupted hold**, in seconds, rather than adding time before and after a release. At 10 Hz a window with 30 consecutive matching observations spans 2.9 s, not 3.0 s.

| Named case                                                        | Visual reference        | MediaPipe Full       | MoveNet Thunder |
| ----------------------------------------------------------------- | ----------------------- | -------------------- | --------------- |
| `jumping-jack-frontal` (independent Trainwell athlete)            | 2 complete reps         | 2                    | 2               |
| `jumping-jack-side` (same recording, after camera cut)            | 2 complete reps         | 0; 32/32 frames lost | 0; 3/32 lost    |
| `jack-arms-only` (planted lateral raise)                          | 0 of either jack        | 0 for both           | 0 for both      |
| `squat-hold` (Live Lean)                                          | 4.9 s at depth          | 4.9 s                | 4.9 s           |
| `squat-hold-second` (XFit Daily)                                  | 2.9 s at depth          | 2.9 s                | 2.9 s           |
| `squat-hold-shallow`, `squat-hold-standing`, `squat-hold-release` | 0 s, fresh tracker each | 0 s each             | 0 s each        |
| `squat-hold-through-release` (XFit Daily, no reset when rising)   | 3.9 ± 0.1 s             | 4.0 s                | 4.3 s           |

The named squat windows require `yt-dlp` on `PATH` in addition to FFmpeg. They use actual unsupported holds, not wall sits. The side-on jack and uninterrupted squat release are diagnostics with the original human references: `--assert-counts` is expected to flag the misses, not silently accept them. For jumping jacks, face the camera so the separation of the feet is visible.

## Burpee, push-up and five new filmed checks

These are complete reps visually counted in the specified window, not form-quality ratings. Both providers see the same encoded frames at 10 Hz. Each result is **counted reps; tracker-lost frames / sampled frames**. The baseline for the follow-up is `5bc11e5`. Clips used to revise a rule are development examples, not held-out accuracy estimates.

| Named case                           | Visual reference                                    | MediaPipe Full    | MoveNet Thunder WebGL |
| ------------------------------------ | --------------------------------------------------- | ----------------- | --------------------- |
| `burpee` (CrossFit)                  | 3 complete                                          | 3; 0/136          | 0; 77/136             |
| `burpee-side` (MuscleWiki)           | 3 complete; final stand without jump                | 1; 0/148          | 3; 0/148              |
| `squat-thrust` (Commons)             | 0 strict burpees or push-ups                        | 0 for both; 0/121 | 0 for both; 42/121    |
| `push-up` (101–104 s archive window) | 2 complete, third descent incomplete                | 2; 0/30           | 0; 4/30               |
| `push-up-side` (StrengthLog)         | 1 complete                                          | 1; 0/23           | 1; 0/23               |
| `sit-up` (StrengthLog)               | 1 lying/seated/lying                                | 1; 0/41           | 1; 0/41               |
| `bicycle-crunch` (StrengthLog)       | 1 alternating pair, starts and ends twisted         | 1; 0/16           | 1; 1/16               |
| `heel-tap` (Sweat)                   | 2 pairs of alternating lateral hand-to-heel reaches | 2; 0/58           | 2; 0/58               |
| `bicycle-crunch-slow` (Trainwell)    | 2 pairs before the camera cut                       | 1; 2/68           | 1; 1/68               |
| `heel-tap-long` (MuscleWiki)         | 6 pairs                                             | 5; 0/126          | 0; 32/126             |
| `heel-tap-holdout` (MuscleWiki)      | 4 pairs; separate athlete, not used for tuning      | 2; 0/110          | 0; 5/110              |
| `forward-lunge` (StrengthLog)        | 1 forward step and return                           | 1; 0/37           | 0; 1/37               |
| `reverse-lunge` (StrengthLog)        | 2 backward steps and returns                        | 2; 0/62           | 1; 1/62               |

**What changed.** In the CrossFit clip the previous tracker counted 2 burpees on Full and none on Thunder. The new burpee rules recognize hands taking weight during entry and a deep press; they discard an unfinished press rather than borrowing a phase from the next attempt. Full reacquired the athlete with one extra detection on the **same image** at 12.31 s. In the MuscleWiki clip Thunder improved from 2 to 3; Full previously credited the final stand incorrectly, now credits the first complete rep instead. A separate male MuscleWiki side-view example with four jumps still produced no reps on either provider. For the oblique push-up, an arm-based scale and opposite-arm evidence recover the extended pose when perspective shortens the torso. Full went from 0 to 2 on the archive clip; Thunder went from 0 to 1 on the StrengthLog clip. No reps are awarded across missing observations.

**What validation exposed.** Neither lunge previously counted on either provider. The revised tracker can use diagonal ankle travel, a planted support foot, shin direction and hip descent. Both providers counted **zero wrong-direction reps** on both clips. Thunder still lost a frame mid-rep on each.

**Alternating floor exercises.** Both providers previously counted zero pairs on the StrengthLog bicycle crunch and Sweat heel taps. The bicycle clip starts twisted, not in tabletop: an observed twist can now start a cycle, but only the opposite twist and a return earn a pair. The active diagonal needs a bent knee and the opposite elbow moving toward it, with the other leg lengthened. For heel taps the tracker compares wrist travel with the centered pose, not just wrist-to-ankle proximity. When one wrist is hidden in side view, movement of that shoulder relative to the hips and the visible arm can indicate a lateral bend. This is a proxy for the reach, **not proof that the hand touched the heel**. On a separate 10 s filmed leg-only heel-drop window (100 frames), neither exercise earned any pairs on either detector.

**Reproduce** with Node 22.18+, FFmpeg, locked dependencies and Playwright Chromium:

```sh
npm run test:providers -- --case reverse-lunge
npm run test:providers -- --case sit-up --assert-counts
npm run test:providers -- --case bicycle-crunch --assert-counts
npm run test:providers -- --case heel-tap --assert-counts
```

Use any named case from the table. `scripts/filmed-cases.mjs` lists source URLs, single-pass GIF handling via the runner, windows, crops, frame counts and reference counts. Only the offline harness downloads footage, into a temporary directory. Reports include rep timestamps, signed count error and lost frames; opposite lunge directions and similar floor prescriptions are scored on the same landmarks. Optional `--assert-counts` returns nonzero for a mismatch or an entirely lost trial. Normal mode reports misses rather than stopping at the first one. These results are from Chromium 159 on macOS arm64, not mobile live-camera benchmarks.

## Previous revision: filmed examples

We visually counted complete movements, then compared the original tracker (`688ce91`) and the revised rules on the same production-model landmarks. Each cell is **reps before / after**, not an accuracy estimate. These are development examples, not held-out athletes.

| Source window                                                                                                                                      | Visible reps | MediaPipe Full | MoveNet Thunder (WebGL) |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | -----------: | -------------: | ----------------------: |
| [StrengthLog squat jump](https://www.strengthlog.com/wp-content/uploads/2025/09/jump-squat.gif), one 2.6 s pass                                    |            2 |          0 / 2 |                   0 / 2 |
| [Physitrack rope-assisted low pogo](https://media.physitrack.com/exercises/195c936f-b5e9-4efd-a67f-d6f2485b1b20/en/video_720p.mp4), 38.0 to 41.0 s |            5 |          4 / 5 |                   2 / 2 |
| [CrossFit burpee](https://upload.wikimedia.org/wikipedia/commons/3/34/CrossFit_Burpee.webm), full 13.656 s                                         |            3 |          0 / 2 |                   0 / 0 |

The squat-jump example starts crouched and lands directly into the next squat; insisting on a standing calibration missed both. Both pogo providers retained tracking for all 30 frames, so MoveNet's misses cannot be explained by lost tracking alone. For burpees, brief floor support and a chest-to-floor push-up mattered. MediaPipe lost 1/136 frames; MoveNet lost 77/136. We did not bridge tracking loss to manufacture reps. No independent clip matching the prescribed front-jack (feet apart, both arms straight forward) was verified; its evidence is landmark replay only.

To reproduce, encode the linked window with FFmpeg using `-vf 'fps=10,scale=640:-2' -an -c:v libvpx-vp9 -pix_fmt yuv420p` (width **360** and `-ignore_loop 1` for the filmed squat GIF), then `node scripts/check-providers.mjs /tmp/clip.webm EXERCISE_ID`. No source media is bundled with the app.

## Earlier evaluation: continuous video

The tracker was frozen before scoring. We extracted 640-pixel-wide, 10 fps clips from the archive's original source URLs without bundling or uploading video. We visually reviewed all 30 sampled images per clip, separately from model output. A rep requires the starting pose, excursion and return _within the window_; a partly observed rep is not rounded up. Hold ground truth covers the 2.9 s between the first and last observations, not the file's 3.0 s duration. These are small manually reviewed examples, not an independently adjudicated multi-rater benchmark.

Results from the compiled subpath browser harness, Chromium 159.0.8154.6 on macOS arm64. Model pairs saw identical video timestamps. Each result is **earned (signed error); tracker-lost frames / 30**.

| Source, start in seconds (each window 3 s) | Prescribed                | Visual reference                           | MediaPipe Full  | MoveNet Thunder |
| ------------------------------------------ | ------------------------- | ------------------------------------------ | --------------- | --------------- |
| `_knIf9vF4k4`, 101.0                       | push-up                   | 2 reps; third descent incomplete           | 0 (-2); 0/30    | 0 (-2); 4/30    |
| `tmEeghaHoz0`, 337.4                       | squat                     | 1 rep; next descent incomplete             | 1 (0); 0/30     | 1 (0); 0/30     |
| `_knIf9vF4k4`, 282.7                       | jumping-jack              | 3 closed/open/closed cycles                | 0 (-3); 0/30    | 0 (-3); 0/30    |
| `_knIf9vF4k4`, 545.0                       | plank                     | 2.9 s forearm-and-toes hold                | 2.9 s (0); 0/30 | 2.9 s (0); 0/30 |
| `_knIf9vF4k4`, 282.7                       | squat during jacks        | 0 squats                                   | 0 (0); 0/30     | 0 (0); 0/30     |
| `_knIf9vF4k4`, 10.0                        | squat during introduction | 0 squats; standing speaker then title card | 0 (0); 15/30    | 0 (0); 30/30    |

No false squat credit on these two negative windows does not establish a population false-positive rate. The oblique push-up foreshortens the torso, and only one frame on each detector passed the jack's open-pose rule. A usable landmark detection is not the same as a matching posture.

Two additional plank windows expose limitations. At `_knIf9vF4k4` 531.0 s the ankles are outside the crop, so a human cannot verify toe support: Full nevertheless credited 0.8 s (19/30 lost), Thunder 0 s (30/30 lost). At `tmEeghaHoz0` 1659.6 s the performer raises alternating legs rather than maintaining an ordinary plank: Full and Thunder both credited 0 s (0/30 and 30/30 lost). We do not relabel either window as a verified continuous 2.9 s hold.

To reproduce any row, substitute its source, start and prescribed ID. Use Node 22.18+, FFmpeg, the project's locked dependencies and Playwright Chromium. The remote source video is needed only by this offline evaluation, not by the workout application.

```sh
source_id=_knIf9vF4k4; start=545; exercise=plank
ffmpeg -ss "$start" -i "https://www.projectraoul.nl/research/fitness-videos/serve/$source_id.mp4" \
  -t 3 -vf 'scale=640:-2,fps=10' -an -c:v libvpx-vp9 /tmp/alez-eval.webm
node scripts/check-providers.mjs /tmp/alez-eval.webm "$exercise"
```

## Historical exports: posture labels, not reps

`_INPUT/student-report.md` Appendix A defines jumping-jack state 1 as open, 2 as closed; push-up 1 extended, 2 lowered; squat 1 standing, 2 lowered; plank 1 forearm-supported. `postures-grid.csv` names four more exercises but contains no training labels for them. The burpee sequence is taken from the workout brief, not inferred from the archive's state count.

`scripts/evaluate-motion.mjs` joins on the annotated **frame ID**, including source identity, and deduplicates repeated IDs. There are 1,729 unique annotations from 12 labeled source videos, not four independent datasets; 1,709 IDs appear in all four detector exports. `sources-grid.csv` also lists videos with no labeled frames. Some frame IDs and the frame-grid timestamp field disagree; no continuous trajectory is reconstructed from these sparse annotations.

The nine development sources contributed 1,183 frames. Three **whole sources**, `_knIf9vF4k4`, `tmEeghaHoz0` and `3sEeVJEXTfY`, contributed 546 test frames covering all four labeled exercises. All exports of the same screenshot stay on the same side. This is a fixed source-wise split, not a verified person-wise split. No random split, classifier training, interpolation, temporal oversampling or learned weights. On development frames, loosening projected push-up straightness and support-plane tolerances increased correct push-up postures from 81 to 101/340 (BlazePose) and from 188 to 290/340 (Thunder) before the held-out run.

Cells are **correct exact phase / lost**, both counts out of the column denominator. The exercise is prescribed, not predicted. Missing exports, low confidence, wrong phase and abstentions are not counted as correct. Lost includes absent exports; `waiting` means insufficient geometric evidence despite usable landmark confidence. This is a still-frame loss measure, not seconds lost.

| Historical export            | Push-up (141) | Squat (95) | Jumping-jack (275) | Plank (35) | Correct / 546 |
| ---------------------------- | ------------: | ---------: | -----------------: | ---------: | ------------: |
| BlazePose                    |       53 / 17 |     87 / 1 |            130 / 2 |     14 / 8 |   284 (52.0%) |
| MoveNet SinglePose Thunder   |        71 / 4 |     87 / 7 |          123 / 111 |     11 / 7 |   292 (53.5%) |
| MoveNet SinglePose Lightning |       71 / 13 |     94 / 1 |          133 / 107 |     13 / 7 |   311 (57.0%) |
| PoseNet                      |        0 / 75 |     73 / 0 |            147 / 8 |     0 / 31 |   220 (40.3%) |

The archived detector revisions are not recorded in the CSV. Historical BlazePose is not a rerun of current MediaPipe Full. The exports do not contain reliable independently labeled complete sets, elapsed hold intervals or rest negatives, so rep/hold error cannot be computed from those CSVs alone.

## Rules and replay checks

The production tracker uses common 2D joints in source pixels. Joint angles and torso-length ratios reduce sensitivity to size; image vertical distinguishes upright from floor work. Jacks, alternating floor exercises, lunges and jumps require bilateral landmarks. Lunges and jumps also use foot positions relative to an observed standing baseline, so they require a stationary camera. A score below 0.25 fails the joint-confidence gate. This common cutoff is not a calibrated probability and reports very different loss rates across models. No optional depth or detector-specific joints are required.

The movement definitions drive both the state machine and demo sequence. Most phases require two agreeing observations. Pogo, squat jump and burpee can use a single airborne observation. A rapid pogo can return to ground for just one sample. These are 2D proxies, not proof of takeoff; for pogo and squat jumps a visible planted toe can veto ankle rise, but MoveNet has no toe landmark. Burpees still require lowered and re-extended floor support, a tuck and a landing. A front-jack can use a single shoulder-height reach between confirmed closed stances; an observed overhead sweep invalidates it. Both head-on (foreshortened arms) and oblique projections have replay coverage.

Static holds accrue only between two matching observations. One ambiguous posture freezes the streak, excludes both adjacent intervals and does not add time; a second mismatch breaks it. Any missing/unreliable pose, provider change, explicit reset, or gap above 0.35 s invalidates continuity. The tracker has no workout clock and cannot credit a pause by itself.

```sh
npm run test:unit
node scripts/evaluate-motion.mjs --dev
node scripts/evaluate-motion.mjs
```

At 20 Hz the dynamic demos each produced 3/3 reps and the two hold demos each produced 1.45/1.45 s. Regression checks include mirrored cycles, opposite-direction lunges, same-side vs. opposite-side extensions, squats without takeoff, partial cycles, hold jitter and tracking loss. Synthetic fixtures check these definitions; they are not independent evidence of real-world exercise recognition.

## Catalog audit

The workout and practice counters consume the same tracker. Rep count, hold time and form quality are distinct: a partial cycle earns no rep or quality; completed reps contribute equally to mean quality, while verified hold intervals contribute in proportion to their duration. Quality measures projected joint positions, not independently labeled form. We did not retrain either pose model.

| Prescription                       | What is scored; main limitation                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Squat, squat hold                  | Knee bend and return, or observed time at depth. A lunge can resemble a squat from the side.                                                     |
| Plank, push-up                     | Forearm alignment for the hold; extended/bent/extended arms for the rep. Oblique push-ups remain a known miss in the historical clip.            |
| Jumping-jack, front-jack           | Wide feet plus overhead or forward arms, respectively, and return. A front-jack's quality uses both foot spread and shoulder-height reach.       |
| Pogo jump, squat jump              | Bilateral foot rise and return, with a shallow bounce versus a loaded squat. A stationary camera and visible feet matter more than arm position. |
| Burpee                             | A complete push-up, tuck, jump and landing. A squat thrust without the push-up is intentionally not a rep.                                       |
| Forward lunge, reverse lunge       | Step direction relative to the starting footprint and return; a straight-on view can hide the step.                                              |
| Bicycle crunch, heel tap, dead bug | One left/right pair, not one rep per side. Loss of the far-side joints interrupts the pair.                                                      |
| Glute bridge, sit-up               | Hip lift and return, or torso rise and return; side views expose the change most clearly.                                                        |

The unit suite also replays each exercise against the other prescriptions. Some are not valid negatives: a full burpee includes a push-up and a squat jump, and a squat hold can legitimately accrue brief intervals during the bottom of other movements. We exclude those overlaps rather than presenting a misleading recognition rate.

### Independent illustrated examples

We visually reviewed the [glute bridge](https://fitnessprogramer.com/wp-content/uploads/2021/02/Glute-Bridge-.gif) and [dead bug](https://fitnessprogramer.com/wp-content/uploads/2021/05/Dead-Bug.gif) animations. Each was decoded once with FFmpeg (`-ignore_loop 1 -vf 'scale=640:-2,fps=10' -an -c:v libvpx-vp9`), then looped with `-stream_loop 1` for another 0.5 s of the starting pose to include the final return. These are crossfaded drawings, **not people on a webcam**. The production browser harness on Chromium 159/macOS arm64 reported:

| Example         | Visually depicted             | MediaPipe Full     | MoveNet Thunder WebGL |
| --------------- | ----------------------------- | ------------------ | --------------------- |
| Bridge, 3.4 s   | 1 lift and return             | 1 rep, 0/34 lost   | 1 rep, 0/34 lost      |
| Dead bug, 5.4 s | 1 alternating pair and return | 0 reps, 43/54 lost | 0 reps, 54/54 lost    |

On a separate [BurnFit squat-jump illustration](https://burnfit.io/en/wp-content/uploads/sites/3/2026/01/JUMP_SQT.gif) not used to adjust the rule, both providers counted its one complete jump (49 frames, width 360). An [illustrated burpee variant](https://burnfit.io/en/wp-content/uploads/sites/3/2026/01/BURPEE.gif) went from high plank to tuck without a push-up: both providers correctly counted zero strict burpees. This is a negative example, not evidence that complete burpees count.

In the dead-bug example the providers returned poses, but the bilateral joints rarely passed the confidence gate. Loosening that gate on a drawing is not evidence that an occluded limb moved correctly.

## Limits on use

No positive filmed-human windows for front-jack, glute bridge or dead bug in this report. For the other exercises the few examples do not establish generalization to new people, camera heights, lighting, speeds or mobility variations. No representative Android or iOS Safari testing here. Chromium seeking and software inference at prerecorded timestamps are not live camera FPS or phone latency benchmarks. Optional YOLO and RTMO are not validated by this tracker evaluation.
