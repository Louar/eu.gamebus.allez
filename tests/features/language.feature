Feature: App language
  Scenario Outline: First visit uses the browser language or English fallback
    Given my browser language is "<browser>"
    Then the home page and workout player use "<app>"

    Examples:
      | browser | app |
      | nl-NL   | nl  |
      | nl-BE   | nl  |
      | en-GB   | en  |
      | fr-FR   | en  |

  Scenario: An explicit language choice overrides the browser
    Given my browser language is "nl-NL"
    When I choose English in Dutch settings
    Then the home page and workout player use "en"
