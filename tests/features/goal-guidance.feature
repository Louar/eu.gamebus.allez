Feature: Personal goal guidance
  Scenario: A completed private workout can inform a draft without saving anything
    Given Today is open in "en" at 390 pixels
    Then I can try the duration from my private recap without saving

  Scenario Outline: Try and undo a smaller goal without tracking in <language> at <width> pixels in <theme> mode
    Given a first visit in the goal sandbox at <width> pixels in "<theme>" mode
    When I draft three fifteen-minute workouts in "<language>"
    Then I can try and undo the smaller goal by keyboard in "<language>" without overflow

    Examples:
      | language | width | theme |
      | en       | 320   | light |
      | en       | 320   | dark  |
      | nl       | 320   | light |
      | nl       | 320   | dark  |
      | en       | 1280  | light |
      | en       | 1280  | dark  |
      | nl       | 1280  | light |
      | nl       | 1280  | dark  |

  Scenario: Review starts with my actual goal and cancel discards the suggestion
    Given a first visit in the goal sandbox at 320 pixels in "dark" mode
    And four complete weeks of short workouts under my fifteen-minute goal
    When I review my goal from Today and try the suggested five minutes
    And I cancel the change and close the editor
    Then after reload my weekly goal is still three workouts of 15 minutes

  Scenario: Only explicit confirmation replaces the current goal
    Given a first visit in the goal sandbox at 1280 pixels in "light" mode
    And four complete weeks of short workouts under my fifteen-minute goal
    When I review my goal from Today and try the suggested five minutes
    And I confirm saving the suggested goal
    Then after reload my weekly goal is now three workouts of 5 minutes

  Scenario: Declining a review persists beyond the current tab
    Given a first visit in the goal sandbox at 320 pixels in "light" mode
    And four complete weeks of short workouts under my fifteen-minute goal
    When I keep my current goal on Today
    Then the review stays dismissed after reload and in another tab
    And after reload my weekly goal is still three workouts of 15 minutes
