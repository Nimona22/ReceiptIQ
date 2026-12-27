-- A missing Storage schema or skipped bucket migration must fail this check.
do $$
begin
  if (select count(*) from storage.buckets
      where id in ('payment-evidence', 'receipt-uploads') and public is false
        and file_size_limit = 5242880
        and allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf']) <> 2 then
    raise exception 'Expected both private buckets with 5 MiB limits and the approved MIME types';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass)
    or exists (select from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and roles && array['public','anon','authenticated']::name[]) then
    raise exception 'Storage must require server-issued signed access';
  end if;
end;
$$;
