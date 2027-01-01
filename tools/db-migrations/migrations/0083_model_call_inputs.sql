ALTER TABLE "model_call" ADD COLUMN "inputs" jsonb;--> statement-breakpoint
ALTER TABLE "model_call" ADD CONSTRAINT "model_call_inputs_check" CHECK (
        inputs IS NULL
        OR (
          jsonb_typeof(inputs -> 'instructions') = 'object'
          AND inputs -> 'instructions' <> '{}'::jsonb
          AND jsonb_typeof(inputs -> 'model') = 'string'
          AND jsonb_typeof(inputs -> 'tools') = 'array'
          AND jsonb_typeof(inputs -> 'settings') = 'object'
        ) IS TRUE
      );