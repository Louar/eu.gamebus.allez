Feature: Measure known exercises in local video clips
  Background:
    Given I open "/train/validate" and select a local folder

  Scenario: Filter clips and score repetitions
    Given the folder contains the following files:
      | filename                                      |
      | my-Workout_2-0-9500-push-up-5x-1m-0f-good.mp4 |
      | push-up-10x-1m-0f-good.mp4                    |
      | push-up-8x-1m-1f-good.mp4                     |
      | squat-10x-1m-0f-good.mp4                      |
      | unknown.mp4                                   |
    When I start MediaPipe validation for push-up, Male, 1 person and Good
    Then only the first two files are processed and "unknown.mp4" is identified as unrecognized
    When the model detects 5 and 9 repetitions respectively
    Then overall, Male, 1 person and Good each have 2 samples
    And exact accuracy is 50% and accuracy within 1 repetition is 100%
    And MAE is 0.5 and bias is -0.5 repetitions
    And I see each expected and detected count and processing time relative to video duration

  Scenario: Normalize seconds and milliseconds before scoring
    Given the folder contains "q_vXOV1BmIQ-27000-57000-plank-30s-1m-2f.mp4" and "plank-30000ms-0m-1f.mp4"
    When I validate plank with MoveNet, All genders, Any people and Unspecified quality
    And both detections are 28500 ms
    Then both expected values are 30000 ms and both are within 5 percent
    When I reduce the tolerance to 4 percent
    Then neither is within tolerance and MAE remains 1500 ms

  Scenario: Keep partial results and separate failures
    Given a matching file is corrupt and another matching file is playable
    When I start validation and cancel during a third file
    Then progress stops and the corrupt file has an individual error
    And the playable file remains scored with sample size 1
    And no video data was sent to a server
