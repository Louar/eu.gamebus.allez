Feature: Annotate local workout videos without uploading footage
  Background:
    Given I open "/train/classify" and select "Video title [cbKkB3POqaY].mp4"

  Scenario: Slice without assigning exercises to the whole video
    When I seek to 3000 ms on the time ruler and split
    And I drag the start of the right slice to 3500 ms
    Then two adjacent uncategorized slices meet at 3500 ms
    When I verify only the right slice as a push-up interval
    Then the left slice remains muted and is excluded from batch export
    And I can select the left slice and trim it with either handle
    And previous exports remain read-only on a separate track

  Scenario: Restore the video and its previous exports
    Given I selected a previous exports folder and made two cuts
    When I return from the validation page
    Then the workout and matching previous exports reopen with the saved cuts
    And I can forget the last selection without deleting the annotations

  Scenario: Verify, export and reimport a clip
    Then the source ID is "cbKkB3POqaY"
    When I mark in at 12000 ms with I and out at 24500 ms with O
    And I enter 10 push-up repetitions, 1 male, 0 females and good quality
    And I verify the annotation with S and export it
    Then I download a playable H.264 MP4 called "cbKkB3POqaY-12000-24500-push-up-10x-1m-good.mp4"
    When I select the export folder containing clips from multiple sources
    Then only this video's previously exported intervals appear on the timeline
    And the exported interval is distinct from the verified annotation

  Scenario: Reopen a legacy clip and preserve source coordinates
    When I open the 5 second clip "my-Workout_2-12000-17000-forward-lunge-6x-0m-1f-good.mp4"
    Then the source ID is "my-Workout_2" and the editable interval spans 0 to 5000 ms
    And the draft shows 6 forward lunges, 0 males, 1 female and good quality
    When I select previous exports containing the following files:
      | filename                                      |
      | my-Workout_2-13000-14000-squat-1x-1f.mp4      |
      | my-workout_2-13000-14000-squat-1x-1f.mp4      |
      | my-Workout_2-18000-19000-squat-1x-1f.mp4      |
    Then only one previous export appears, between 1000 and 2000 ms
    When I mark in at 500 ms, verify and export
    Then the filename is "my-Workout_2-12500-17000-forward-lunge-6x-1f-good.mp4"

  Scenario: Reopen a source-free clip without replacing saved work
    When I open "forward-lunge-8x-2m.mp4"
    Then the full clip is prefilled with 8 forward lunges, 2 males, 0 females and unspecified quality
    When I change the value to 7, clear the female count and reopen the same file
    Then my unfinished edit takes priority over the filename
    And the suggested export name is "forward-lunge-7x-2m.mp4"
    When I also clear the male count
    Then I cannot verify the annotation

  Scenario: Resume an unfinished edit
    When I override the ID with "my-Workout_2"
    And I select a saved interval on the zoomed timeline
    Then playback seeks to its start and its fields load
    When I drag the end marker and step one frame backward
    And I play the interval at half speed with looping enabled
    Then playback returns to the start at the end marker
    When I reload and reopen the same local video
    Then the ID and unfinished edit are restored without storing the video

  Scenario: Detect conflicts
    Given a verified squat between 1000 and 9000 ms
    When I create a second squat at the same boundaries
    Then the duplicate cannot be saved
    When I change the start to 8000 ms
    Then I see an overlap warning
    And I can save the distinct interval and subsequently delete it

  Scenario: Proposals require review
    Given a manual annotation and footage containing multiple exercise bouts
    When I analyze push-up and plank with MediaPipe and MoveNet
    And I cancel after two proposals appear
    Then the manual annotation is unchanged and the two proposals remain editable
    And neither proposal is eligible for export
    When I reject one and correct the other including the missing participant counts
    And I accept and verify the corrected proposal
    Then batch export includes only the manual and newly verified clips
