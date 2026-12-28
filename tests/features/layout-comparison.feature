Feature: Changing the workout view is presentation only

  Scenario Outline: The studio header works before and during a workout
    Then the studio logo opens home and progress stays visible at <width> by <height>

    Examples:
      | width | height |
      | 393   | 852    |
      | 852   | 393    |
      | 900   | 640    |

  Scenario Outline: The studio circuit editor header stays visible
    Then the circuit editor title and close button stay visible at <width> by <height>

    Examples:
      | width | height |
      | 393   | 852    |
      | 667   | 375    |
      | 844   | 390    |
      | 1440  | 800    |

  Scenario Outline: Saved workouts match the unswitched run
    Then repeated layout changes preserve the "<routine>" workout and recap

    Examples:
      | routine             |
      | 30-second timer     |
      | timer only          |
      | two rounds          |
      | substitution        |
      | early finish        |
      | continuation        |

  Scenario: Retry an unverified campaign by reopening the same task
    Given a GameBus task opens a conflicting Allez link with two timed exercises
    When I preview the first exercise in the embed
    And I start the embedded workout
    And I finish the campaign using the timer instead
    Then GameBus has received no workout activity
    Given a GameBus task opens a conflicting Allez link with two timed exercises
    When I preview the first exercise in the embed
    And I start the embedded workout
    And I replay the campaign retry without layout changes
    Then GameBus receives a single final activity with both steps and the completed round
    And I record the baseline submission

    Given a GameBus task opens a conflicting Allez link with two timed exercises
    When I preview the first exercise in the embed
    And I start the embedded workout
    And I cycle the embedded layouts
    And I finish the campaign using the timer instead
    Then GameBus has received no workout activity
    Given a GameBus task opens a conflicting Allez link with two timed exercises
    When I preview the first exercise in the embed
    And I start the embedded workout
    And I replay the campaign retry with layout changes
    Then GameBus receives a single final activity with both steps and the completed round
    And the submission matches the baseline
