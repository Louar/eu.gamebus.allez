Feature: Keep control of an interrupted workout

  Scenario Outline: Instructions freeze rest with <remaining> seconds left
    Given I enter today's workout with history off
    When I start the countdown
    And <elapsed> seconds pass
    Then the rest clock reads "<clock>"
    When I read exercise instructions for 15 seconds
    Then the same phase is paused until I resume
    When <remaining> seconds pass
    Then the next movement starts once with 30 seconds left

    Examples:
      | elapsed | remaining | clock |
      | 31      | 9         | 0:09  |
      | 39      | 1         | 0:01  |

  Scenario: Instructions respect readiness, countdown, work and an existing pause
    Given I enter today's workout with history off
    When I read exercise instructions for 15 seconds
    Then the player is still waiting for Start now
    When I begin the five-second countdown
    And 2 seconds pass
    And I read exercise instructions for 15 seconds
    Then the same phase is paused until I resume
    When 3 seconds pass
    Then the player is exercising
    When 5 seconds pass
    And I read exercise instructions for 15 seconds
    Then the same phase is paused until I resume
    When I pause before reading exercise instructions
    Then the same phase is paused until I resume

  Scenario Outline: Exits protect active and paused time with history <history>
    Given I enter today's workout with history <history>
    When I start the countdown
    And 3 seconds pass
    Then I can resume safely after trying Finish
    When 12 seconds pass
    Then I can resume safely after trying the logo
    When 3 seconds pass
    Then I can resume safely after trying browser Back
    And I can resume safely after trying browser Back while paused
    And confirming Finish ends the workout once with history <history>

    Examples:
      | history |
      | on      |
      | off     |

  Scenario Outline: Rapid <input> on Start cannot skip countdown in <view>
    Given I enter today's workout with history off
    When I activate Start now twice by <input> in <view>
    Then countdown survives and Pause and Resume stay in place through work and rest

    Examples:
      | input   | view   |
      | Enter   | Mirror |
      | pointer | Equal  |
      | Enter   | Guide  |
      | pointer | timer  |
