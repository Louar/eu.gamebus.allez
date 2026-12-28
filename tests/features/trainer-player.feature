Feature: Trainer player entry
  Scenario Outline: Test playback does not count as a workout
    Given I launch a trainer test with recording "<recording>"
    When I change test settings and pause during real playback
    And I leave test playback by "<exit>"
    Then I am back in the editor without saving activity or settings

    Examples:
      | recording | exit       |
      | on        | completion |
      | off       | finish     |
      | on        | back       |

  Scenario: A shared prescription is not a test
    Given I follow a trainer link with a test query parameter
    Then I can review the prescription before starting and return to its setup
