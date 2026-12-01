export type Locale = "en" | "de";
export type MessageValues = Record<string, string | number>;

// English source messages are stable keys. Every supported locale must cover the catalog.
const german = {
  Overview: "Übersicht",
  "Development preview": "Entwicklungsvorschau",
  "Preview workspace · Changes reset on refresh":
    "Vorschau-Arbeitsbereich · Änderungen werden beim Neuladen zurückgesetzt",
  "Dashboard preview": "Dashboard-Vorschau",
  "Populated Dashboard": "Dashboard mit Beispieldaten",
  "Empty Dashboard": "Leeres Dashboard",
  "No projects yet": "Noch keine Projekte",
  "Set up your workspace": "Arbeitsbereich einrichten",
  "Start with a task. Projects and calendar connections can be added when those features become available.":
    "Beginnen Sie mit einer Aufgabe. Projekte und Kalender können ergänzt werden, sobald diese Funktionen verfügbar sind.",
  "No tasks to review yet": "Noch keine Aufgaben zu prüfen",
  "Overdue tasks and follow-ups will appear here as you add work to your workspace.":
    "Hier erscheinen überfällige Aufgaben und Rückfragen, sobald Sie Aufgaben hinzufügen.",
  "Add a task": "Aufgabe hinzufügen",
  "No events scheduled": "Keine Termine geplant",
  "Your meetings and deadlines will appear here. Calendar connections are not available yet.":
    "Hier erscheinen Ihre Besprechungen und Fristen. Kalenderverbindungen sind noch nicht verfügbar.",
  "Connect calendar": "Kalender verbinden",
  "Coming soon": "Demnächst verfügbar",
  "Create your first project": "Erstes Projekt erstellen",
  "Keep related tasks, milestones, and documents together. Project creation is coming soon.":
    "Bündeln Sie zusammengehörige Aufgaben, Meilensteine und Dokumente. Das Erstellen von Projekten wird bald verfügbar sein.",
  "Create project": "Projekt erstellen",
  "Nothing to search yet": "Noch keine durchsuchbaren Inhalte",
  "Tasks you capture will be searchable here.":
    "Erfasste Aufgaben können Sie hier durchsuchen.",
  Light: "Hell",
  Dark: "Dunkel",
  "Switch to light mode": "Zum hellen Modus wechseln",
  "Switch to dark mode": "Zum dunklen Modus wechseln",
  "Research group": "Forschungsgruppe",
  "Workspace metrics": "Kennzahlen des Arbeitsbereichs",
  "Open tasks": "Offene Aufgaben",
  "Current workspace": "Aktueller Arbeitsbereich",
  "This session": "Diese Sitzung",
  Captured: "Erfasst",
  Deadlines: "Fristen",
  "Work overview": "Aufgabenübersicht",
  "Task status": "Aufgabenstatus",
  "{count} tasks": "{count} Aufgaben",
  "Open tasks by priority": "Offene Aufgaben nach Priorität",
  "Open tasks by assignee": "Offene Aufgaben nach Zuständigkeit",
  "Task counts, not an estimate of capacity.":
    "Aufgabenanzahl, keine Schätzung der Kapazität.",
  high: "Hoch",
  normal: "Normal",
  low: "Niedrig",
  Phase: "Phase",
  Priority: "Priorität",
  "Calendar warnings are counted separately.":
    "Kalenderwarnungen werden separat gezählt.",
  "{count} open": "{count} offen",
  "{count} overdue": "{count} überfällig",
  "{count} today": "{count} heute",
  "Next deadline": "Nächste Frist",
  Overlap: "Überschneidung",
  Events: "Termine",
  Event: "Termin",
  "All projects": "Alle Projekte",
  "Search by title, person, project, or keyword…":
    "Titel, Person, Projekt oder Stichwort suchen…",
  "Clear search": "Suche leeren",
  "Result type": "Ergebnistyp",
  "Any status": "Jeder Status",
  "Reset filters": "Filter zurücksetzen",
  "Suggested open tasks": "Vorgeschlagene offene Aufgaben",
  "Sorted by relevance": "Nach Relevanz sortiert",
  "Search results": "Suchergebnisse",
  "Similar match": "Ähnlicher Treffer",
  "Try fewer words or adjust the filters.":
    "Weniger Wörter verwenden oder Filter anpassen.",
  Navigate: "Navigieren",
  "Open result": "Ergebnis öffnen",
  Close: "Schließen",
  Projects: "Projekte",
  Tasks: "Aufgaben",
  Calendar: "Kalender",
  People: "Personen",
  Decisions: "Entscheidungen",
  Documents: "Dokumente",
  Workspace: "Arbeitsbereich",
  WORKSPACE: "ARBEITSBEREICH",
  "Research workspace": "Forschungsbereich",
  "Workspace sidebar": "Arbeitsbereich-Navigation",
  "Main navigation": "Hauptnavigation",
  "LabOS overview": "LabOS-Übersicht",
  "YOUR PROJECTS": "IHRE PROJEKTE",
  "Project shortcuts": "Projektverknüpfungen",
  "Not available in this preview": "In dieser Vorschau nicht verfügbar",
  "{projects} projects · {people} members":
    "{projects} Projekte · {people} Mitglieder",
  "Principal investigator": "Forschungsgruppenleitung",
  "Postdoctoral researcher": "Postdoc",
  "PhD researcher": "Promovierende",
  "Research assistant": "Wissenschaftliche Hilfskraft",
  "Skip to content": "Zum Inhalt springen",
  "Open navigation": "Navigation öffnen",
  "Close navigation": "Navigation schließen",
  "Search workspace": "Arbeitsbereich durchsuchen",
  "Search workspace…": "Arbeitsbereich durchsuchen…",
  "Interface language": "Sprache der Oberfläche",
  "View attention items": "Offene Punkte anzeigen",
  "QUICK CAPTURE": "SCHNELLERFASSUNG",
  "Quick capture": "Schnellerfassung",
  "Capture a task or follow-up": "Aufgabe oder Rückfrage erfassen",
  "Capture a task or follow-up…": "Aufgabe oder Rückfrage erfassen…",
  "Capture project": "Projekt zuordnen",
  "No project": "Kein Projekt",
  Capture: "Erfassen",
  Attention: "Handlungsbedarf",
  "Filter attention items": "Offene Punkte filtern",
  All: "Alle",
  Overdue: "Überfällig",
  "Follow-ups": "Rückfragen",
  "overdue ·": "überfällig ·",
  "follow-ups": "Rückfragen",
  Resolve: "Erledigen",
  Reopen: "Wieder öffnen",
  Resolved: "Erledigt",
  Open: "Offen",
  "Mark resolved": "Als erledigt markieren",
  "Reopen item": "Erneut öffnen",
  "View all attention items": "Alle offenen Punkte anzeigen",
  "Show resolved ({count})": "Erledigte anzeigen ({count})",
  "Hide resolved": "Erledigte ausblenden",
  "No open items": "Keine offenen Punkte",
  "All items are resolved.": "Alle Punkte sind erledigt.",
  "No open items in this category.":
    "Keine offenen Punkte in dieser Kategorie.",
  "No open attention items.": "Keine offenen Punkte mit Handlungsbedarf.",
  "Item resolved.": "Punkt erledigt.",
  "Item reopened.": "Punkt erneut geöffnet.",
  "Captured for this session.": "Für diese Sitzung erfasst.",
  "Captured for review.": "Zur Prüfung erfasst.",
  "Just captured": "Gerade erfasst",
  "2 days overdue": "2 Tage überfällig",
  "1 day overdue": "1 Tag überfällig",
  "Waiting since 13 Nov": "Ausstehend seit 13. Nov.",
  "Follow up today": "Heute nachfragen",
  "Calendar conflict": "Terminkonflikt",
  Undo: "Rückgängig",
  "Dismiss notification": "Hinweis schließen",
  Timeline: "Zeitplan",
  "Your upcoming schedule": "Anstehende Termine",
  "Deadlines only": "Nur Fristen",
  Today: "Heute",
  Tomorrow: "Morgen",
  "Coming up": "Demnächst",
  Later: "Später",
  "Next 7 days": "Nächste 7 Tage",
  "Beyond this week": "Nach dieser Woche",
  Due: "Fällig",
  Deadline: "Frist",
  Milestone: "Meilenstein",
  "Project milestone": "Projektmeilenstein",
  "No deadlines in this period.": "Keine Fristen in diesem Zeitraum.",
  "No scheduled items.": "Keine Termine geplant.",
  "All times in Berlin · CET": "Zeitzone Berlin · MEZ",
  meeting: "Besprechung",
  deadline: "Frist",
  milestone: "Meilenstein",
  "Active projects": "Aktive Projekte",
  "Project progress": "Projektfortschritt",
  "{name} progress": "Fortschritt: {name}",
  "On track": "Im Plan",
  "Needs attention": "Handlungsbedarf",
  "Lab workspace": "Laborbereich",
  "{count} more people": "{count} weitere Personen",
  "Close dialog": "Dialog schließen",
  "Assigned to": "Zuständig",
  Unassigned: "Nicht zugewiesen",
  "No due date": "Kein Fälligkeitsdatum",
  When: "Wann",
  Where: "Wo",
  Status: "Status",
  Progress: "Fortschritt",
  "Next milestone": "Nächster Meilenstein",
  Team: "Team",
  "{count}% complete": "{count}% abgeschlossen",
  "All day": "Ganztägig",
  "Search your workspace": "Arbeitsbereich durchsuchen",
  "WORKSPACE SEARCH": "SUCHE IM ARBEITSBEREICH",
  "Search tasks, projects, and schedule":
    "Aufgaben, Projekte und Termine durchsuchen",
  "Search tasks, projects, schedule…": "Aufgaben, Projekte, Termine suchen…",
  Task: "Aufgabe",
  Project: "Projekt",
  Schedule: "Termin",
  "Start typing to search": "Suchbegriff eingeben",
  "{count} result": "{count} Ergebnis",
  "{count} results": "{count} Ergebnisse",
  "No results": "Keine Ergebnisse",
  "Try another search term.": "Versuchen Sie einen anderen Suchbegriff.",
  "Sample data · Changes reset on refresh":
    "Beispieldaten · Änderungen werden beim Neuladen zurückgesetzt",
  // Tasks page
  "All tasks": "Alle Aufgaben",
  "Tasks you own and tasks you are waiting on.":
    "Aufgaben in Ihrer Verantwortung und Aufgaben, auf die Sie warten.",
  "New task": "Neue Aufgabe",
  "Saved task views": "Gespeicherte Aufgabenansichten",
  Active: "Aktiv",
  "My overdue": "Meine überfälligen",
  "Waiting for others": "Warte auf andere",
  "Others waiting for me": "Andere warten auf mich",
  "Due this week": "Diese Woche fällig",
  "Blocked milestones": "Blockierte Meilensteine",
  Completed: "Abgeschlossen",
  "Open and in-progress tasks.": "Offene und laufende Aufgaben.",
  "Tasks you own whose deadline has passed.":
    "Ihre Aufgaben, deren Frist abgelaufen ist.",
  "Tasks owned by someone else that you requested.":
    "Aufgaben anderer Personen, auf die Sie warten.",
  "Tasks you own that someone else requested.":
    "Ihre Aufgaben, auf die andere warten.",
  "Your tasks due in the next 7 days.":
    "Ihre Aufgaben mit Frist in den nächsten 7 Tagen.",
  "Milestones with an open blocking task.":
    "Meilensteine mit offener blockierender Aufgabe.",
  "Completed and cancelled tasks.": "Abgeschlossene und abgebrochene Aufgaben.",
  "Filter tasks": "Aufgaben filtern",
  "Filter tasks by title or description…":
    "Aufgaben nach Titel oder Beschreibung filtern…",
  Person: "Person",
  Anyone: "Beliebig",
  "Sort by": "Sortieren nach",
  "Newest first": "Neueste zuerst",
  "Title A–Z": "Titel A–Z",
  "Follow up": "Nachfragen",
  "In progress": "In Bearbeitung",
  Cancelled: "Abgebrochen",
  Blocked: "Blockiert",
  "Waiting for {name}": "Warte auf {name}",
  "{name} is waiting for you": "{name} wartet auf Sie",
  "No deadline": "Keine Frist",
  "No reply for {count} working days":
    "Seit {count} Arbeitstagen keine Antwort",
  "{count} open blocker": "{count} offener Blocker",
  "{count} open blockers": "{count} offene Blocker",
  "No tasks yet": "Noch keine Aufgaben",
  "Capture your first task and it will show up here.":
    "Erfassen Sie Ihre erste Aufgabe, dann erscheint sie hier.",
  "No matching tasks": "Keine passenden Aufgaben",
  "No tasks in this view": "Keine Aufgaben in dieser Ansicht",
  "Nothing in this view.": "In dieser Ansicht gibt es nichts.",
  "Requested by": "Angefordert von",
  "Linked event": "Verknüpfter Termin",
  "No description.": "Keine Beschreibung.",
  // Profile settings
  "Profile settings":
    "Profileinstellungen",
  "Settings":
    "Einstellungen",
  "Profile unavailable":
    "Profil nicht verfügbar",
  "Loading profile…":
    "Profil wird geladen …",
  "Your profile could not be loaded. The rest of the workspace is still available.":
    "Ihr Profil konnte nicht geladen werden. Der übrige Arbeitsbereich ist weiterhin verfügbar.",
  "Try again":
    "Erneut versuchen",
  "Profile settings are a preview. Changes are simulated, last until you refresh the page and do not update a real account.":
    "Die Profileinstellungen sind eine Vorschau. Änderungen werden simuliert, gelten bis zum Neuladen der Seite und ändern kein echtes Konto.",
  "Personal information":
    "Persönliche Angaben",
  "Your name and picture identify you in the workspace.":
    "Ihr Name und Ihr Bild kennzeichnen Sie im Arbeitsbereich.",
  "Academic title":
    "Akademischer Titel",
  "For example Dr. or Prof. Dr.":
    "Zum Beispiel Dr. oder Prof. Dr.",
  "First name":
    "Vorname",
  "Last name":
    "Nachname",
  "Optional":
    "Optional",
  "Enter your first name.":
    "Geben Sie Ihren Vornamen ein.",
  "Enter your last name.":
    "Geben Sie Ihren Nachnamen ein.",
  "Use at most {count} characters.":
    "Verwenden Sie höchstens {count} Zeichen.",
  "Profile picture":
    "Profilbild",
  "Upload picture":
    "Bild hochladen",
  "Change picture":
    "Bild ändern",
  "Remove picture":
    "Bild entfernen",
  "JPEG, PNG or WebP, up to 2 MB. Without a picture, your initials are shown.":
    "JPEG, PNG oder WebP, bis 2 MB. Ohne Bild werden Ihre Initialen angezeigt.",
  "New picture selected. Save to apply it.":
    "Neues Bild ausgewählt. Speichern Sie, um es zu übernehmen.",
  "The picture will be removed when you save.":
    "Das Bild wird beim Speichern entfernt.",
  "Choose a JPEG, PNG or WebP image.":
    "Wählen Sie ein JPEG-, PNG- oder WebP-Bild.",
  "Choose an image smaller than 2 MB.":
    "Wählen Sie ein Bild unter 2 MB.",
  "The selected file is empty.":
    "Die ausgewählte Datei ist leer.",
  "Personal information saved for this session. No account data was changed.":
    "Persönliche Angaben für diese Sitzung gespeichert. Es wurden keine Kontodaten geändert.",
  "Professional information":
    "Berufliche Angaben",
  "Describes your position so colleagues can identify you. It does not change your access or permissions.":
    "Beschreibt Ihre Position, damit Kolleginnen und Kollegen Sie zuordnen können. Ihr Zugriff und Ihre Berechtigungen ändern sich dadurch nicht.",
  "Professional role":
    "Berufliche Rolle",
  "For example Professor, PhD Student or Research Assistant.":
    "Zum Beispiel Professor/in, Doktorand/in oder wissenschaftliche Hilfskraft.",
  "The group or lab you work in, as you would like it shown.":
    "Die Gruppe oder das Labor, in dem Sie arbeiten, so wie es angezeigt werden soll.",
  "Enter your professional role.":
    "Geben Sie Ihre berufliche Rolle ein.",
  "Professional information saved for this session. No account data was changed.":
    "Berufliche Angaben für diese Sitzung gespeichert. Es wurden keine Kontodaten geändert.",
  "Email address":
    "E-Mail-Adresse",
  "The address you use to sign in and receive notifications.":
    "Die Adresse, mit der Sie sich anmelden und Benachrichtigungen erhalten.",
  "Current email address":
    "Aktuelle E-Mail-Adresse",
  "Verified":
    "Bestätigt",
  "Not verified":
    "Nicht bestätigt",
  "Requested new address":
    "Angeforderte neue Adresse",
  "Awaiting confirmation":
    "Bestätigung ausstehend",
  "Withdraw request":
    "Anfrage zurückziehen",
  "Withdrawing…":
    "Wird zurückgezogen …",
  "The request could not be withdrawn. Try again.":
    "Die Anfrage konnte nicht zurückgezogen werden. Versuchen Sie es erneut.",
  "New email address":
    "Neue E-Mail-Adresse",
  "Enter a new email address.":
    "Geben Sie eine neue E-Mail-Adresse ein.",
  "Enter a valid email address, for example name@university.edu.":
    "Geben Sie eine gültige E-Mail-Adresse ein, zum Beispiel name@university.edu.",
  "This is already your current email address.":
    "Das ist bereits Ihre aktuelle E-Mail-Adresse.",
  "A confirmation for this address is already pending.":
    "Für diese Adresse steht bereits eine Bestätigung aus.",
  "If confirmation is required, a link is sent to the new address. Your current address stays in use until the new one is confirmed. In this preview, no email is sent.":
    "Falls eine Bestätigung erforderlich ist, wird ein Link an die neue Adresse gesendet. Ihre aktuelle Adresse bleibt in Gebrauch, bis die neue bestätigt ist. In dieser Vorschau wird keine E-Mail gesendet.",
  "Request email change":
    "E-Mail-Änderung anfordern",
  "Email change requested for this session. No confirmation email was sent.":
    "E-Mail-Änderung für diese Sitzung angefordert. Es wurde keine Bestätigungs-E-Mail gesendet.",
  "Pending email change withdrawn.":
    "Ausstehende E-Mail-Änderung zurückgezogen.",
  "Password":
    "Passwort",
  "Change the password you use to sign in to LabOS.":
    "Ändern Sie das Passwort, mit dem Sie sich bei LabOS anmelden.",
  "Current password":
    "Aktuelles Passwort",
  "New password":
    "Neues Passwort",
  "Confirm new password":
    "Neues Passwort bestätigen",
  "Show password":
    "Passwort anzeigen",
  "Hide password":
    "Passwort verbergen",
  "Enter your current password.":
    "Geben Sie Ihr aktuelles Passwort ein.",
  "Enter a new password.":
    "Geben Sie ein neues Passwort ein.",
  "Use at least {count} characters.":
    "Verwenden Sie mindestens {count} Zeichen.",
  "Choose a password that differs from your current one.":
    "Wählen Sie ein Passwort, das sich von Ihrem aktuellen unterscheidet.",
  "Confirm your new password.":
    "Bestätigen Sie Ihr neues Passwort.",
  "The passwords do not match.":
    "Die Passwörter stimmen nicht überein.",
  "Password requirements":
    "Passwortanforderungen",
  "At least {count} characters":
    "Mindestens {count} Zeichen",
  "Different from your current password":
    "Anders als Ihr aktuelles Passwort",
  "Confirmation matches":
    "Bestätigung stimmt überein",
  "Met":
    "Erfüllt",
  "Not met yet":
    "Noch nicht erfüllt",
  "Password changes are simulated in this preview. Your current password is not checked and your sign-in password stays the same.":
    "Passwortänderungen werden in dieser Vorschau simuliert. Ihr aktuelles Passwort wird nicht geprüft und Ihr Anmeldepasswort bleibt unverändert.",
  "Update password":
    "Passwort aktualisieren",
  "Password change simulated. Your current password was not checked and no account password was changed.":
    "Passwortänderung simuliert. Ihr aktuelles Passwort wurde nicht geprüft und kein Kontopasswort wurde geändert.",
  "Save changes":
    "Änderungen speichern",
  "Cancel":
    "Abbrechen",
  "Saving…":
    "Wird gespeichert …",
  "The simulated request failed. Your entries are kept, so you can try again.":
    "Die simulierte Anfrage ist fehlgeschlagen. Ihre Eingaben bleiben erhalten, sodass Sie es erneut versuchen können.",
  "Discard unsaved changes?":
    "Ungespeicherte Änderungen verwerfen?",
  "You have changes on this page that have not been saved. If you leave now, they will be lost.":
    "Auf dieser Seite gibt es ungespeicherte Änderungen. Wenn Sie die Seite jetzt verlassen, gehen sie verloren.",
  "Keep editing":
    "Weiter bearbeiten",
  "Discard changes":
    "Änderungen verwerfen",
  "Saving your changes":
    "Ihre Änderungen werden gespeichert",
  "Your changes are still being saved. You will continue as soon as saving is finished.":
    "Ihre Änderungen werden noch gespeichert. Sie werden weitergeleitet, sobald das Speichern abgeschlossen ist.",
  "Stay on this page":
    "Auf dieser Seite bleiben",
  "The image could not be read. Choose a different file.":
    "Das Bild konnte nicht gelesen werden. Wählen Sie eine andere Datei.",
} as const;

export type TranslationKey = keyof typeof german;
export const dictionaries: Record<Locale, Record<TranslationKey, string>> = {
  en: Object.fromEntries(
    Object.keys(german).map((key) => [key, key]),
  ) as Record<TranslationKey, string>,
  de: german,
};

export function translate(
  locale: Locale,
  key: TranslationKey,
  values?: MessageValues,
): string {
  return dictionaries[locale][key].replace(
    /\{(\w+)\}/g,
    (match, name: string) => String(values?.[name] ?? match),
  );
}

// Domain labels may be translated; research titles and user-authored content stay intact.
export function translateLabel(locale: Locale, value: string): string {
  return Object.hasOwn(dictionaries[locale], value)
    ? translate(locale, value as TranslationKey)
    : value;
}
