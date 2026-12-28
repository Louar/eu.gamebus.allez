Feature: Authoring a circuit
  Scenario: Batch editing and preview on a narrow phone
    Given I open a clean trainer editor
    When I add three movements together
    Then I can undo and redo the batch and change timing
    And preview and browser Back preserve the changed circuit

  Scenario: Random filters are per occurrence
    Given I open a clean trainer editor
    When I stage two distinct random rules with a squat
    Then both rules survive reload and link delivery

  Scenario: Test and adapt an unfinished workout
    Given I open a clean trainer editor
    When I add three movements together
    And I test four exercises for two rounds and return with Back
    Then I can undo the rounds and adapt an independent copy
