# Security model

Use this template only where workspace users and repository maintainers are trusted to administer the Docker host. The runner can create privileged containers and mount host paths through the Docker socket. It mounts the storage root for all workspaces. A repository hook running there can read or change other workspace data. UUIDs organize storage and provide no security boundary.

- Separate trust domains onto different hosts. Restrict who may create workspaces, change templates and push to trusted repositories.
- Review Dockerfiles, Features, Compose files, lifecycle commands and their dependencies before each start. Prefer HTTPS and immutable reviewed inputs.
- Restrict access to Docker inspection, Terraform state, Coder logs and backups. They can contain credentials. Log filtering is best effort.
- Plan retention for deleted workspaces. Clones, service data and generated configuration can survive deletion.
- Report sensitive issues privately using GitHub's **Report a vulnerability** option when available. Never include live tokens or private workspace data in a public issue.
