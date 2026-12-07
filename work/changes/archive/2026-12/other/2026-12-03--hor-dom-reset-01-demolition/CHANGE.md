# HOR-DOM-RESET-01 | Domain demolition

**Status:** Done — squash-merged to main
**Branch:** `change/hor-dom-reset-01-demolition`   (landed as 0e068a1ab)
**Base:** `914ac379141e6e9ce4c611d44c310740c580af6e`

Owner-commissioned removal of the rejected gameplay domain implementations (Library, Storyteller, Campaign authority/contracts, Story execution/interface, Admin). Surviving domain inventory: `content-packages`, `story-persistence`. Drizzle declarations relocated to `tools/db-migrations/src/retired-schema/` for migration compatibility only.

Supersedes active construction direction for Library and Workbench, Storyteller Mission, Campaign and Scene Authority, Durable Story Execution, and Playable Campaign Integration. Historical product intent, archived Changes and Git history are preserved; incomplete implementation work is not marked accepted.