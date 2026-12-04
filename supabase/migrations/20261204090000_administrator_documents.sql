-- Administrator captures like the Sales Coordinator (owner, 4 Dec 2026): "can Sinah get more or less the same capturing
-- system like Koketso". The Administrator already registers files through the staff intake (intake_require_actor treats
-- her as the Coordinator) and now gets the same client-document handling: upload, list and open (every open logged in
-- the staff history), bank statements included. This widens CLAUDE.md security rule 7 from "owner + Sales Coordinator"
-- to "owner + Sales Coordinator + Administrator". She still cannot delete documents, change them or set verification
-- (documents_owner_all and set_document_verification stay owner-only). Partners, agents and clients are unchanged.
-- Only this helper changes; every storage policy and RPC that calls it picks the new rule up.
create or replace function public.coordinator_handles_documents()
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.staff_role_of() in ('coordinator', 'administrator'), false);
$$;
revoke all on function public.coordinator_handles_documents() from public, anon, authenticated;
grant execute on function public.coordinator_handles_documents() to authenticated;
