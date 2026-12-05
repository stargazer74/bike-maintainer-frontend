Feature: Own target values of a vehicle (Epic backend#192)

  Background:
    Given the app runs in portal mode
    And I am logged in as "rider@example.org"
    And a motorcycle "Tenere" with 19600 km exists
    And the vehicle "Tenere" has the task "Zündkerzen prüfen" every 12000 km

  Scenario: A target value linked to a task is suggested when that task is recorded
    Given I open the app
    And I open the vehicle "Tenere"
    When I click "Sollwerte"
    And I click "Eigenen Sollwert hinzufügen"
    And I fill in "Bezeichnung" with "Elektrodenabstand"
    And I fill in "Einheit" with "mm"
    And I fill in "Mindestwert" with "0.6"
    And I fill in "Höchstwert" with "0.7"
    And I select "Zündkerzen prüfen" in "Bei Aufgabe vorschlagen"
    And I click "Sollwert speichern"
    Then the dialog shows "Soll 0,6–0,7 mm"
    And the dialog shows "bei „Zündkerzen prüfen“"
    When I click "Abbrechen"
    Then the dialog is closed
    When I open the tab "Wartung erfassen"
    And I fill in "Datum" with "2026-11-01"
    And I fill in "Kilometerstand" with "19800"
    Then I do not see the text "Elektrodenabstand (mm)"
    When I check "Zündkerzen prüfen"
    And I fill in "Elektrodenabstand (mm)" with "0.8"
    And I click "Wartung speichern"
    Then the maintenance log was sent with the measured value 0.8 for "Elektrodenabstand"

  Scenario: A target value without measurements is deleted after asking
    Given I open the app
    And I open the vehicle "Tenere"
    When I click "Sollwerte"
    And I click "Eigenen Sollwert hinzufügen"
    And I fill in "Bezeichnung" with "Leerlaufdrehzahl"
    And I fill in "Einheit" with "U/min"
    And I fill in "Mindestwert" with "1100"
    And I click "Sollwert speichern"
    Then the dialog shows "min. 1.100 U/min"
    When I click "Leerlaufdrehzahl löschen"
    And I click "Löschen"
    Then the dialog shows "Noch keine eigenen Sollwerte."

  Scenario: A target value needs at least one limit
    Given I open the app
    And I open the vehicle "Tenere"
    When I click "Sollwerte"
    And I click "Eigenen Sollwert hinzufügen"
    And I fill in "Bezeichnung" with "Leerlaufdrehzahl"
    And I fill in "Einheit" with "U/min"
    And I click "Sollwert speichern"
    Then the dialog shows "Bitte einen Mindestwert, einen Höchstwert oder beide eingeben."
