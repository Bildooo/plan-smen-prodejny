# Plán směn pro čtyři prodejny

Samostatná aplikace pro plánování měsíčních směn ve čtyřech prodejnách. Frontend je statický web pro GitHub Pages a data ukládá do samostatného projektu Supabase.

## První přihlášení správce

1. Otevři aplikaci na GitHub Pages.
2. Na kartě **Správce** zadej správcovský e-mail a zvol **Create administrator account**.
3. Potvrď registrační e-mail a vrať se do aplikace. Potom se přihlas.
4. V části **Správa týmu** nastav PINy pracovníkům.

První správcovský účet je omezen na e-mail nakonfigurovaný ve funkci `worker-access`.

## Struktura

- `index.html` — aplikace prohlížeče
- `supabase/migrations/` — počáteční schéma a počáteční roster
- `supabase/functions/worker-access/` — PIN přihlášení a správa směn pracovníků

## Supabase

Frontend používá pouze veřejný publishable klíč. Přístup k tabulkám chrání RLS; PINy se ukládají jako hash a privátní přihlašovací tabulky nejsou přístupné z klienta.
