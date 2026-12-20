Feature: Today and quick sessions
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
