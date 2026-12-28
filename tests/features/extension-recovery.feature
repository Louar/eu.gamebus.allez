Feature: Continue one workout after a reload
  Scenario Outline: An interrupted second extension preserves the planned block
    Given a scheduled 30 second timer with history <history>
    When I finish the planned timer and one extra block
    And I reload during another extension and finish early
    Then one 77 second recap returns to Today with history <history>

    Examples:
      | history |
      | on      |
      | off     |
