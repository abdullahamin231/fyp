-- =============================================================================
-- UNIFY — 00046: incremental analyser publishing
--
-- Teach publish_analysis to compare the analyser's content hash and leave an
-- unchanged node untouched. The hash is stored in the node payload as
-- __analyserContentHash so the already-deployed nodes table needs no column.
-- =============================================================================

create or replace function public.publish_analysis(
  p_workspace_id uuid,
  p_nodes        jsonb,
  p_edges        jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_node      jsonb;
  v_edge      jsonb;
  v_inserted  boolean;
  v_from      uuid;
  v_to        uuid;
  v_edge_id   uuid;
  v_nodes_new int := 0;
  v_nodes_upd int := 0;
  v_nodes_old int := 0;
  v_requested_hash text;
  v_existing_hash text;
  v_payload jsonb;
  v_edges_new int := 0;
  v_edges_old int := 0;
  v_skipped   jsonb := '[]'::jsonb;
begin
  for v_node in select * from jsonb_array_elements(p_nodes) loop
    v_requested_hash := v_node ->> 'contentHash';
    select payload ->> '__analyserContentHash' into v_existing_hash
      from nodes
     where workspace_id = p_workspace_id
       and type = (v_node ->> 'type')::node_type
       and external_id = v_node ->> 'externalId';

    if v_existing_hash is not null and v_existing_hash = v_requested_hash then
      v_nodes_old := v_nodes_old + 1;
      continue;
    end if;

    v_payload := coalesce(v_node -> 'payload', '{}'::jsonb);
    if v_requested_hash is not null then
      v_payload := v_payload || jsonb_build_object('__analyserContentHash', v_requested_hash);
    end if;

    insert into nodes (workspace_id, type, external_id, version, last_modified, payload)
    values (
      p_workspace_id, (v_node ->> 'type')::node_type, v_node ->> 'externalId',
      v_node ->> 'version', now(), v_payload
    )
    on conflict (workspace_id, type, external_id) do update
      set version = excluded.version,
          last_modified = excluded.last_modified,
          payload = excluded.payload
    returning (xmax = 0) into v_inserted;
    if v_inserted then v_nodes_new := v_nodes_new + 1; else v_nodes_upd := v_nodes_upd + 1; end if;
  end loop;

  for v_edge in select * from jsonb_array_elements(p_edges) loop
    select id into v_from from nodes
     where workspace_id = p_workspace_id
       and type = (v_edge ->> 'fromType')::node_type and external_id = v_edge ->> 'from';
    select id into v_to from nodes
     where workspace_id = p_workspace_id
       and type = (v_edge ->> 'toType')::node_type and external_id = v_edge ->> 'to';

    if v_from is null or v_to is null then
      v_skipped := v_skipped || jsonb_build_object(
        'from', v_edge ->> 'from', 'to', v_edge ->> 'to', 'type', v_edge ->> 'type',
        'reason', case when v_from is null then 'from node not in graph' else 'to node not in graph' end);
      continue;
    end if;

    v_edge_id := null;
    insert into edges (from_id, to_id, type, source_class, confidence, resolver, metadata)
    values (
      v_from, v_to, (v_edge ->> 'type')::edge_type, (v_edge ->> 'sourceClass')::source_class,
      (v_edge ->> 'confidence')::real, v_edge ->> 'resolver',
      jsonb_build_object('publishedBy', 'publish_analysis')
    )
    on conflict (from_id, to_id, type) where link_state <> 'revoked' do nothing
    returning id into v_edge_id;
    if v_edge_id is not null then v_edges_new := v_edges_new + 1; else v_edges_old := v_edges_old + 1; end if;
  end loop;

  return jsonb_build_object(
    'nodesInserted', v_nodes_new, 'nodesUpdated', v_nodes_upd,
    'nodesUnchanged', v_nodes_old,
    'edgesInserted', v_edges_new, 'edgesExisting', v_edges_old,
    'edgesSkipped', v_skipped);
end;
$$;

revoke all on function public.publish_analysis(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.publish_analysis(uuid, jsonb, jsonb) to service_role;
