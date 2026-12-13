-- Apply only to a newly created, empty notifications staging database, after storage.sql and revision.sql.
CREATE TABLE notification_test_guard (id INTEGER PRIMARY KEY CHECK(id=1), environment TEXT NOT NULL CHECK(environment='lotoscan-notifications-staging-v1'));
INSERT INTO notification_test_guard VALUES (1,'lotoscan-notifications-staging-v1');
