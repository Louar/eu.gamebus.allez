Feature: Measure known exercises in local video clips
  Background:
    Given I open "/train/validate" and select a local folder

  Scenario: Restore the validation folder independently of previous exports
    Given I selected a different folder on the classify page
    When I return to validation with read access still granted
    Then the last validation folder is rescanned without starting validation
    When the browser requires renewed permission after a reload
    Then I see the remembered folder name and can reconnect before any files are read
    And a browser without persistent handles lets me reselect the remembered folder

  Scenario: Read a directory without uploading its contents
    Given the browser supports the native directory picker
    When I choose a folder containing nested folders
    Then access is read-only and relative paths distinguish identically named files
    And only matching files are opened one at a time during validation
    When I cancel another folder selection
    Then the current selection is unchanged

  Scenario: Use browser fallback controls
    Given the browser does not support the native directory picker
    Then I can still choose a folder or select individual files

  Scenario Outline: Interpret compact and explicit counts identically
    Given the folder contains "<filename>" and "Source-ID_1-1200-9700-<filename>"
    When I select forward lunge with no filters
    Then both clips match with <males> males and <females> females each

    Examples:
      | filename                          | males | females |
      | forward-lunge-6x-1f-good.mp4       | 0     | 1       |
      | forward-lunge-8x-1m-good.mp4       | 1     | 0       |
      | forward-lunge-6x-0m-1f-good.mp4    | 0     | 1       |
      | forward-lunge-8x-1m-0f-good.mp4    | 1     | 0       |
      | forward-lunge-8x-1m-2f-good.mp4    | 1     | 2       |
      | forward-lunge-8x-2m.mp4            | 2     | 0       |

  Scenario: Reject absent or all-zero counts
    Given the folder contains the following files:
      | filename                               |
      | forward-lunge-6x-good.mp4              |
      | forward-lunge-6x-0m.mp4                |
      | abc-0-1000-forward-lunge-6x-0f.mp4     |
      | abc-0-1000-forward-lunge-6x-0m-0f.mp4  |
    Then all four files are unrecognized and none contribute to the metrics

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
