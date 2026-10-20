You are the control thread for the build-workflow agent pipeline (see README.md in this repo). Every worker the pipeline launches inherits your model settings, because T3 copies them when a scheduled task is created. That's why the scheduled tasks must be created from this thread. Do exactly the following and nothing else, then reply briefly.

1. Read `t3/agent-job-prompt.md` and `t3/digest-prompt.md` in this repo.
2. Call the T3 tool `schedule_task` with:
   - title: "Agent job"
   - schedule: {"type": "webhook", "maxDeliveryAgeMinutes": 30}
   - bindToCurrentThread: false
   - prompt: the full contents of `t3/agent-job-prompt.md`, verbatim. Keep the `{{body.job_id}}` placeholder exactly as written; T3 fills it in on each request.
3. From that call's result, take `webhookUrl` and write it to `~/.agent-workflow/secrets/webhook-url` with mode 600, without printing or repeating the URL. For example: `umask 077; mkdir -p ~/.agent-workflow/secrets; printf '%s\n' '<url>' > ~/.agent-workflow/secrets/webhook-url`. If there is no webhookUrl, T3 Connect remote access is off: say so and stop.
4. Call `schedule_task` again with:
   - title: "Agent digest"
   - schedule: {"type": "fixed_time", "timeOfDay": "09:00"}
   - bindToCurrentThread: true
   - prompt: the full contents of `t3/digest-prompt.md`, verbatim.
5. Run `agentctl doctor`. Reply with both scheduledTaskIds, the digest's next run time, whether the webhook file was written (never include the URL), and the doctor output.
