insert into leads (igsid, username, first_seen, last_message_at, source, listing_id, status,
                   turn_count, intent, budget, purpose, area_pref, timeline, financing, phone, handoff_reason)
values ($1, $2, $3::timestamptz, $4::timestamptz, $5, nullif($6, ''), $7, $8::int,
        $9, $10, $11, $12, $13, $14, $15, $16)
on conflict (igsid) do update set
  username        = excluded.username,
  last_message_at = excluded.last_message_at,
  source          = excluded.source,
  listing_id      = excluded.listing_id,
  status          = excluded.status,
  turn_count      = excluded.turn_count,
  intent          = excluded.intent,
  budget          = excluded.budget,
  purpose         = excluded.purpose,
  area_pref       = excluded.area_pref,
  timeline        = excluded.timeline,
  financing       = excluded.financing,
  phone           = excluded.phone,
  handoff_reason  = excluded.handoff_reason
returning *;
