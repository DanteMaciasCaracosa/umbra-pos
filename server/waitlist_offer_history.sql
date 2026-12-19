ALTER TABLE public.waitlist
  ADD COLUMN IF NOT EXISTS offered_times jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notification_message_id text;

UPDATE public.waitlist
SET offered_times = jsonb_build_array(
  jsonb_build_object(
    'time', offered_time,
    'slotKey', notified_slot_key,
    'notifiedAt', notified_at
  )
)
WHERE offered_times = '[]'::jsonb
  AND notified_slot_key IS NOT NULL
  AND offered_time IS NOT NULL;
