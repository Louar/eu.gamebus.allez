Feature: Today and quick sessions
  Scenario: Only the scheduled workout fulfills the plan
    Given Today is open in "en" at 820 pixels
    When I can schedule tomorrow without changing today's workout
    Then a quick alternative leaves the plan intact until I start it early and extend it

  Scenario: Repeat a gentle return without replacing a ten-minute goal
    Given Today is open in "en" at 320 pixels
    Then I can repeat a two-minute return three times without changing my goal

  Scenario: Stop before and just after the timer begins
    Given Today is open in "en" at 390 pixels
    Then setup exits directly and two seconds offers a different exercise

  Scenario: Multiple plans never add another tab
    Given Today is open in "en" at 1280 pixels
    Then I can manage multiple plans without enabling tracking

  Scenario: Change the prepared duration without creating a goal
    Given Today is open in "en" at 390 pixels
    Then I can cancel and apply the Today duration picker

  Scenario: Simulation stays separate from personal history
    Given Today is open in "en" at 390 pixels
    Then I can simulate a workout without changing my history

  Scenario Outline: Start from Today without camera permission
    Given Today is open in "<language>" at <width> pixels
    Then I can decline the camera and complete the introduction privately

    Examples:
      | language | width |
      | en       | 320   |
      | en       | 390   |
      | en       | 768   |
      | en       | 1280  |
      | nl       | 320   |
      | nl       | 390   |
      | nl       | 768   |
      | nl       | 1280  |

  Scenario: Remember explicit opt-outs without requiring tracking
    Given Today is open in "en" at 390 pixels
    Then sound and camera opt-outs survive reload and player navigation

  Scenario: Recorded effort and activity remain available locally
    Given Today is open in "en" at 390 pixels
    Then I can revise my effort response before saving
    And I can inspect my recent workout without leaving Today

  Scenario: Remove local data only after confirmation
    Given Today is open in "en" at 390 pixels
    When I can revise my effort response before saving
    Then I can cancel or confirm deletion while keeping my preferences

  Scenario: Customize a prepared workout without a goal
    Given Today is open in "en" at 320 pixels
    Then I can customize a workout or set a goal from Today

  Scenario: A future workout stays accessible from Today without a third tab
    Given Today is open in "en" at 320 pixels
    Then I can schedule tomorrow without changing today's workout

  Scenario: Schedule an existing goal workout
    Given the December goal history is stored on this device
    Then I can open the planner from Today

  Scenario: Remember the classification model in advanced settings
    Given Today is open in "en" at 320 pixels
    Then I can change the classification model and keep it after reloading

  Scenario: Enable local saving from empty workout history
    Given Today is open in "en" at 320 pixels
    Then I can enable local saving from empty workout history

  Scenario Outline: Decide whether to enable tracking and save a private session
    Given Today is open in "en" at 390 pixels
    Then I can choose whether to enable tracking and save <records> session records

    Examples:
      | records |
      | 0       |
      | 1       |

  Scenario: Extend a 30 second session and finish just once
    Given Today is open in "en" at 320 pixels
    Then I can continue the same session for another thirty seconds

  Scenario: Reach a duration goal by continuing a customized session
    Given Today is open in "en" at 390 pixels
    Then I can extend twelve minutes to meet a fifteen minute goal

  Scenario: Recover from a failed tracking preference write
    Given Today is open in "en" at 320 pixels
    Then I can inspect my exercises and retry tracking without losing the workout
