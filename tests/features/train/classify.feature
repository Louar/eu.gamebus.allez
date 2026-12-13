Feature: Annotate local workout videos without uploading footage
  Background:
    Given I open "/train/classify" and select "Video title [cbKkB3POqaY].mp4"

  Scenario: Verify, export and reimport a clip
    Then the source ID is "cbKkB3POqaY"
    When I mark in at 12000 ms with I and out at 24500 ms with O
    And I enter 10 push-up repetitions, 1 male, 0 females and good quality
    And I verify the annotation with S and export it
    Then I download a playable H.264 MP4 called "cbKkB3POqaY-12000-24500-push-up-10x-1m-0f-good.mp4"
    When I select the export folder containing clips from multiple sources
    Then only this video's previously exported intervals appear on the timeline
    And the exported interval is distinct from the verified annotation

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
