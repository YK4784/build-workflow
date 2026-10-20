Maintenance task. T3 copies model settings when a scheduled task is created, so after changing this thread's model or effort, the worker webhook has to be recreated from this thread. Do these steps in order and nothing else:

1. Call `list_scheduled_tasks` and note the scheduledTaskId of the task titled "Agent job".
2. Call `schedule_task` with title "Agent job", schedule {"type": "webhook", "maxDeliveryAgeMinutes": 30}, bindToCurrentThread: false, and the full contents of `t3/agent-job-prompt.md` (in this repo) as the prompt, verbatim.
3. Write the NEW task's `webhookUrl` to `~/.agent-workflow/secrets/webhook-url`. Replace the old file atomically with mode 600 and never print the URL. For example: `umask 077; printf '%s\n' '<url>' > ~/.agent-workflow/secrets/webhook-url.new && mv ~/.agent-workflow/secrets/webhook-url.new ~/.agent-workflow/secrets/webhook-url`.
4. Only after the file is written, call `delete_scheduled_task` on the OLD "Agent job" id from step 1. Leave "Agent digest" alone.
5. Reply with the new scheduledTaskId, and confirm that the old one was deleted and the file was updated. Never include any URL.
