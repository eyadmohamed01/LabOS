"""Initial workspace, identity, task and calendar tables."""

from alembic import op

revision = "0001_workspace"
down_revision = None
branch_labels = None
depends_on = None

DDL = """
CREATE SCHEMA labos;
REVOKE ALL ON SCHEMA labos FROM PUBLIC;
CREATE TABLE labos.workspaces (
    id uuid PRIMARY KEY,
    name varchar(160) NOT NULL,
    timezone varchar(80) NOT NULL
);
CREATE TABLE labos.people (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES labos.workspaces(id),
    name varchar(160) NOT NULL,
    initials varchar(12) NOT NULL,
    UNIQUE (workspace_id, id)
);
CREATE TABLE labos.memberships (
    workspace_id uuid NOT NULL REFERENCES labos.workspaces(id),
    auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    person_id uuid NOT NULL,
    role varchar(12) NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    active boolean NOT NULL,
    PRIMARY KEY (workspace_id, auth_user_id),
    UNIQUE (workspace_id, person_id),
    FOREIGN KEY (workspace_id, person_id) REFERENCES labos.people(workspace_id, id)
);
CREATE INDEX ix_labos_memberships_account ON labos.memberships(auth_user_id);
CREATE TABLE labos.projects (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES labos.workspaces(id),
    code varchar(32) NOT NULL,
    name varchar(160) NOT NULL,
    description text NOT NULL,
    discipline varchar(160) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('on-track', 'needs-attention')),
    phase varchar(80) NOT NULL,
    due_date date,
    active boolean NOT NULL,
    UNIQUE (workspace_id, id),
    UNIQUE (workspace_id, code)
);
CREATE TABLE labos.project_members (
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    person_id uuid NOT NULL,
    PRIMARY KEY (workspace_id, project_id, person_id),
    FOREIGN KEY (workspace_id, project_id) REFERENCES labos.projects(workspace_id, id),
    FOREIGN KEY (workspace_id, person_id) REFERENCES labos.people(workspace_id, id)
);
CREATE TABLE labos.calendar_events (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES labos.workspaces(id),
    kind varchar(12) NOT NULL CHECK (kind IN ('meeting', 'deadline', 'milestone')),
    title varchar(200) NOT NULL CHECK (length(trim(title)) > 0),
    description text NOT NULL,
    date date NOT NULL,
    time time,
    end_time time CHECK (end_time IS NULL OR (time IS NOT NULL AND time < end_time)),
    location varchar(200),
    project_id uuid,
    UNIQUE (workspace_id, id),
    FOREIGN KEY (workspace_id, project_id) REFERENCES labos.projects(workspace_id, id)
);
CREATE INDEX ix_labos_calendar_by_date ON labos.calendar_events(workspace_id, date, time);
CREATE TABLE labos.event_attendees (
    workspace_id uuid NOT NULL,
    event_id uuid NOT NULL,
    person_id uuid NOT NULL,
    PRIMARY KEY (workspace_id, event_id, person_id),
    FOREIGN KEY (workspace_id, event_id) REFERENCES labos.calendar_events(workspace_id, id),
    FOREIGN KEY (workspace_id, person_id) REFERENCES labos.people(workspace_id, id)
);
CREATE TABLE labos.tasks (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES labos.workspaces(id),
    title varchar(200) NOT NULL CHECK (length(trim(title)) > 0),
    description text NOT NULL,
    owner_id uuid NOT NULL,
    requester_id uuid,
    created_by_id uuid NOT NULL,
    related_person_id uuid,
    project_id uuid,
    event_id uuid,
    blocks_id uuid CHECK (blocks_id <> id),
    course_id varchar(120),
    due_date date,
    due_time time CHECK (due_time IS NULL OR due_date IS NOT NULL),
    created_date date NOT NULL,
    last_contact_date date,
    follow_up_after_days integer CHECK (follow_up_after_days >= 0),
    offset_amount integer CHECK (offset_amount BETWEEN -366 AND 366),
    offset_unit varchar(16) CHECK (offset_unit IN ('calendar-days', 'working-days')),
    status varchar(16) NOT NULL CHECK (status IN ('open', 'in-progress', 'completed', 'cancelled')),
    source varchar(16) NOT NULL CHECK (source IN ('manual', 'capture', 'calendar', 'suggestion')),
    priority varchar(8) CHECK (priority IN ('high', 'normal', 'low')),
    milestone boolean NOT NULL,
    request_id uuid,
    request_fingerprint varchar(64),
    CHECK ((offset_amount IS NULL AND offset_unit IS NULL)
        OR (offset_amount IS NOT NULL AND offset_unit IS NOT NULL AND event_id IS NOT NULL)),
    UNIQUE (workspace_id, id),
    UNIQUE (workspace_id, created_by_id, request_id),
    FOREIGN KEY (workspace_id, owner_id) REFERENCES labos.people(workspace_id, id),
    FOREIGN KEY (workspace_id, requester_id) REFERENCES labos.people(workspace_id, id),
    FOREIGN KEY (workspace_id, created_by_id) REFERENCES labos.people(workspace_id, id),
    FOREIGN KEY (workspace_id, related_person_id) REFERENCES labos.people(workspace_id, id),
    FOREIGN KEY (workspace_id, project_id) REFERENCES labos.projects(workspace_id, id),
    FOREIGN KEY (workspace_id, event_id) REFERENCES labos.calendar_events(workspace_id, id),
    FOREIGN KEY (workspace_id, blocks_id) REFERENCES labos.tasks(workspace_id, id)
);
CREATE INDEX ix_labos_tasks_by_due_date ON labos.tasks(workspace_id, due_date, due_time);
CREATE INDEX ix_labos_tasks_by_event ON labos.tasks(workspace_id, event_id)
"""


def upgrade() -> None:
    for statement in DDL.split(";"):
        op.execute(statement.strip())


def downgrade() -> None:
    for table in (
        "tasks", "event_attendees", "calendar_events", "project_members",
        "projects", "memberships", "people", "workspaces",
    ):
        op.drop_table(table, schema="labos")
    op.execute("DROP SCHEMA labos")
