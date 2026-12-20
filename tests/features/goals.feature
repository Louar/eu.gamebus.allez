Feature: Personal workout goals
  Scenario: Inspect and plan without changing recorded progress
    Given the December goal history is stored on this device
    Then the dashboard separates live progress from closed weeks
    When I inspect Friday's workout and compare the next goal
    And I plan a Monday workout and reload
    Then the dashboard separates live progress from closed weeks
    And my Monday plan can be edited without counting as a workout

  Scenario: Inspect historical goals without changing the live target
    Given the December goal history is stored on this device
    When I open Progress and reload
    Then I see the timeline and distinct recorded efforts
    And I can filter and inspect a date without losing the period
