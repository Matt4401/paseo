# Fork releases

This repository is a fork. It publishes its own Linux desktop app on its [GitHub Releases](https://github.com/Matt4401/paseo/releases/latest). [release.md](release.md) describes upstream releases, which are separate.

## Release a version

1. Put a version label on a pull request to `main`, such as `v0.23.0`. Create the label if it does not exist: `gh label create v0.23.0 -R Matt4401/paseo`.
2. Wait for the `Version label` check, then merge.
3. `Fork Release` builds the merge commit and publishes `.deb`, `.AppImage`, `.rpm` and `.tar.gz` files for x64.

A pull request without a version label releases nothing.

## Version rules

- The label is the package version. Use `X.Y.Z`, with or without the `v`. Prereleases are not supported.
- It must be higher than the version in `package.json` and than every earlier fork release. After you merge upstream, `package.json` can raise the minimum.
- The build sets the version. Do not commit it: `package.json` keeps the upstream version, which avoids conflicts when you merge upstream.
- Two open pull requests can have the same label. The first merge takes the version and the second release fails. Change the label of the second pull request, then re-run its failed workflow. The workflow reads the labels again.
- If several releases wait at the same time, GitHub keeps the newest one and cancels the others. The newest build contains their changes.

## Tags and updates

Git tags are `fork-vX.Y.Z`. Upstream owns `vX.Y.Z`: a fork tag with that name would hide the upstream tag, and pushing it would start the upstream release workflows.

The desktop app looks for updates in this repository (`packages/desktop/src/features/app-update-feed.ts`). If you take the upstream value in a merge, the next official release replaces the fork's app.

The packages have the same name as the official ones. Installing one replaces the official app and uses the same `~/.paseo`.
