-- Google sign-in was removed. Everyone signs in with a password.
alter table pharmacy.users drop column google_id, drop column google_email;
