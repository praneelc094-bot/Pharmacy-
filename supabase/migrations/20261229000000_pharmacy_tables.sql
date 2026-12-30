-- Everything lives in its own schema, which Supabase's public API does not serve.
-- Row level security is on with no policies, so even if it were exposed, public keys could read nothing.
create schema if not exists pharmacy;

create table pharmacy.stores(
  id int generated always as identity primary key, slug text not null unique, name text not null,
  status text not null default 'active' check(status in ('active','suspended')),
  owner text not null default '', phone text not null default '',
  address text not null default '', district text not null default '',
  licence_no text not null default '', licence_holder text not null default '', licence_until text not null default '',
  pharmacist text not null default '', pharmacist_reg text not null default '', pharmacist_photo text not null default '',
  shop_can_edit int not null default 1, published int not null default 0, show_quantity int not null default 0,
  stock_updated_on text, created_at timestamptz not null default now());

create table pharmacy.users(
  id int generated always as identity primary key, store_id int references pharmacy.stores(id),
  role text not null check(role in ('admin','shop')), name text not null, login text not null unique,
  password text, active int not null default 1, invite_hash text, invite_until bigint,
  google_id text unique, google_email text not null default '',
  check((role='admin') = (store_id is null)),
  check(google_id is null or role='admin')); -- Google sign-in is for the site admin only
create index users_store on pharmacy.users(store_id);

create table pharmacy.sessions(token_hash text primary key, user_id int not null references pharmacy.users(id), until bigint not null);
create index sessions_user on pharmacy.sessions(user_id);

create table pharmacy.medicines(
  id int generated always as identity primary key, store_id int not null references pharmacy.stores(id),
  name text not null, generic text not null default '', maker text not null default '',
  pack text not null default '', unit text not null default 'strip', schedule text not null default '',
  min_qty int not null default 0, hidden int not null default 0);
create unique index medicines_name on pharmacy.medicines(store_id, lower(name));

create table pharmacy.batches(
  id int generated always as identity primary key, medicine_id int not null references pharmacy.medicines(id),
  batch_no text not null, expiry text, mrp int, qty int not null default 0 check(qty>=0));
create unique index batches_no on pharmacy.batches(medicine_id, lower(batch_no));

create table pharmacy.movements(
  id int generated always as identity primary key, store_id int not null references pharmacy.stores(id), batch_id int not null references pharmacy.batches(id),
  type text not null check(type in ('purchase','sale','return_in','return_out','writeoff','count')),
  delta int not null, on_date text not null, bill_no text not null default '',
  supplier text not null default '', supplier_licence text not null default '',
  patient text not null default '', patient_address text not null default '',
  prescriber text not null default '', prescription_no text not null default '', note text not null default '',
  user_id int not null references pharmacy.users(id), created_at timestamptz not null default now());
create index movements_store on pharmacy.movements(store_id, on_date);
create index movements_batch on pharmacy.movements(batch_id);
create index movements_user on pharmacy.movements(user_id);

-- The log is permanent: a mistake is corrected with a new entry, never by changing an old one.
create function pharmacy.log_is_permanent() returns trigger language plpgsql set search_path = '' as
$$ begin raise exception 'log entries cannot be changed or deleted'; end $$;
create trigger movements_permanent before update or delete on pharmacy.movements for each row execute function pharmacy.log_is_permanent();
create trigger movements_no_truncate before truncate on pharmacy.movements for each statement execute function pharmacy.log_is_permanent();

create table pharmacy.imports(
  id int generated always as identity primary key, store_id int not null references pharmacy.stores(id), user_id int not null references pharmacy.users(id),
  filename text not null, options text not null, rows text not null, done int not null default 0, created_at timestamptz not null default now());
create index imports_store on pharmacy.imports(store_id);
create index imports_user on pharmacy.imports(user_id);

create table pharmacy.photos(name text primary key, store_id int not null references pharmacy.stores(id), mime text not null, data bytea not null);
create index photos_store on pharmacy.photos(store_id);

create table pharmacy.audit(
  id int generated always as identity primary key, store_id int references pharmacy.stores(id), user_id int references pharmacy.users(id),
  action text not null, created_at timestamptz not null default now());
create index audit_store on pharmacy.audit(store_id);
create index audit_user on pharmacy.audit(user_id);

alter table pharmacy.stores enable row level security;
alter table pharmacy.users enable row level security;
alter table pharmacy.sessions enable row level security;
alter table pharmacy.medicines enable row level security;
alter table pharmacy.batches enable row level security;
alter table pharmacy.movements enable row level security;
alter table pharmacy.imports enable row level security;
alter table pharmacy.photos enable row level security;
alter table pharmacy.audit enable row level security;
