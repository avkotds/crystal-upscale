# Crystal Upscale for Photoshop

Upscale one layer with [Crystal Upscaler on Replicate](https://replicate.com/philz1337x/crystal-upscaler). The original layer stays intact. Photoshop embeds the returned PNG as a separate Smart Object and aligns it to the source. Its internal resolution stays full size.

**[Download the latest CCX](https://github.com/avkotds/crystal-upscale/releases/latest)** · [Create a Replicate token](https://replicate.com/account/api-tokens) · [Check Replicate billing](https://replicate.com/account/billing)

## Install

1. Install Adobe Creative Cloud Desktop and Photoshop 25 or newer. Windows with Photoshop 28.0.1 is the tested configuration. macOS and earlier Photoshop releases are unverified.
2. Open the [latest release](https://github.com/avkotds/crystal-upscale/releases/latest). Download the **.ccx** installer and **SHA256SUMS.txt**. The automatically generated source archives are for developers.
3. Compare the installer’s SHA-256 with the checksum. For example, run the following in PowerShell from your download folder for version 0.4.14.

   ```powershell
   Get-FileHash -Algorithm SHA256 .\Crystal-Upscale-0.4.14.ccx
   ```
4. Double-click the CCX. Review the independent developer notice and permissions in Creative Cloud, then confirm installation. [Adobe’s installation guide](https://developer.adobe.com/uxp/guides/how-to/distribution/independent-distribution/) explains this distribution method.
5. Open **Plugins → Crystal Upscale** in Photoshop. In the gear menu, paste your own [Replicate API token](https://replicate.com/account/api-tokens) and select **Save** below the field. **Token saved** appears after a matching read from secure storage and returns when you reopen Settings. Type a replacement to bring back Save. Use **×** to close Settings. The centered **Version** button checks for updates. In the three-dot menu, Verify checks the text in the field against Replicate. An empty field checks the saved token. Verification never saves a replacement or starts a prediction. Forget removes the local token and clears the field.

## Generate

1. Select one visible, unclipped pixel layer or Smart Object in an 8-bit or 16-bit RGB document. OG accepts Select All when Photoshop confirms a solid selection covering the entire canvas. Partial selections are protected. Clear the marquee only if you intend to process the full input. HD and FHD require no marquee. The panel shows the source name, thumbnail and size.
2. Each new layer or document starts at **OG (original canvas)** and **1×**. Click the blue size button to cycle **OG → HD → FHD → OG**. Check the upload size, output size and estimated USD price. Changing the size keeps the current scale and never starts a job.
3. Choose **Scale** (1×, 2×, 3× or 4×) and **Creativity** (0–10, default 8). At 1× the output has the uploaded dimensions. Crystal still processes the image and charges for the prediction. Higher creativity can invent details or change faces and lettering.
4. **Generate uploads the rendered layer to Replicate and may incur a charge.** Only send content you have permission to share. Keep the document and selection unchanged while the job runs.

| Source | Mode and scale | Uploaded | Result | Estimated USD |
| --- | --- | --- | --- | --- |
| 3840 × 2160 | OG 1× (default) | 3840 × 2160 | 3840 × 2160 | $0.10 |
| 3840 × 2160 | HD 1× | 1280 × 720 | 1280 × 720 | $0.05 |
| 3840 × 2160 | FHD 1× | 1920 × 1080 | 1920 × 1080 | $0.05 |
| 3840 × 2160 | HD 3× | 1280 × 720 | 3840 × 2160 | $0.10 |
| 3840 × 2160 | FHD 2× | 1920 × 1080 | 3840 × 2160 | $0.10 |

HD uses 1280 x 720 and Full HD uses 1920 x 1080 for landscape video, reversed for portrait. When the aspect ratio is within 1% of 16:9 or 9:16 and the long side reaches at least 99% of the target, the plugin fits the entire layer into that frame. It adds transparent margins on a scratch copy if needed. For example, a 1927 x 1078 layer gets three transparent rows on each side vertically at Full HD. Other shapes and smaller inputs retain their proportions with a 1280 or 1920 px long-side limit. The size button shows the actual upload dimensions for each preset.

**OG** uses the document dimensions and only the selected layer. The menu shortcut **Use document canvas** also selects OG. This mode preserves the selected layer's position and includes transparent space around it. If part of the layer is outside the canvas, the panel shows how many pixels the upload will crop from each edge before you click Generate. The original layer stays intact. A layer entirely outside the canvas cannot be uploaded in this mode. Click the blue size to return to the layer presets.

Prices use the model’s [output-pixel tiers](https://replicate.com/philz1337x/crystal-upscaler#pricing). Check current terms before generating. Replicate determines the final cost. The panel does not read your credit balance.

### Image quality and limits

The plugin requests PNG, validates its signature, chunks, checksums and dimensions, then places the original download without re-encoding. The small JPEG panel thumbnail stays local. The external model can alter colors, opacity and fine details. A separate Photoshop layer mask helps preserve the original transparency when needed.

The plugin limits sources to 36 megapixels and 16,384 pixels per side, and outputs to 36 megapixels and 8,192 pixels per side. The input PNG limit is 80 MiB. If a cap is exceeded, choose a smaller scale or switch to HD where possible.

### Recover a job

- If the panel offers **Resume prediction**, use the panel menu to continue polling or downloading the current job.
- If placement fails after download, choose **Save last PNG** in the panel menu.
- If submission status is uncertain, check [Replicate predictions](https://replicate.com/predictions) before generating again. A new submission can cost money. Recovery state is held for the current session.

## Update

If you're running 0.4.7 or earlier, use the manual installation steps above once to get 0.4.8 or later. Keep the existing plugin installed.

In 0.4.8 and later, click the green **Version** control in Settings. If a newer stable version exists, the plugin checks the published SHA-256 list and its detached project signature, downloads the CCX into temporary storage, checks the file again and asks Photoshop to open it. No browser download is required. Photoshop can show **Request For Permission** first. Review the file and click **Allow**. Photoshop may offer **Remember my choice**. Review and confirm the replacement in Creative Cloud. You can cancel in either app. Save your work and reopen Photoshop if it still shows the old version.

The updater accepts stable releases from this repository and publisher only. Missing signatures, unexpected download locations, corrupt files and oversized packages stop the update. The project signature is independent of Adobe's installation checks. The plugin never approves a prompt or relaunches Photoshop.

The independent package ID is `com.avkotds.crystalupscale`. The token is stored locally using [Adobe UXP secureStorage](https://developer.adobe.com/photoshop/uxp/2022/uxp-api/reference-js/modules/uxp/key-value-storage/secure-storage). Keep a secure recovery method. Removing the plugin, resetting storage, switching machines or changing plugin IDs can require another sign-in. Forgetting the local token does not revoke it at Replicate.

## Privacy

The plugin sends the PNG, which may include image metadata, and prediction settings directly to Replicate. Authentication is limited to its API. The original model output is downloaded from Replicate’s delivery domains. The plugin requests temporary upload deletion after completion. Replicate controls its own retention. Temporary files can remain locally. Updates use the public GitHub API and its release asset host without the Replicate token or layer data. There is no project-operated proxy or analytics endpoint. Never post a token, private image or signed download URL in an issue.

## Verification and development

Windows verification for 0.4.6 used Creative Cloud’s [Unified Plugin Installer Agent](https://helpx.adobe.com/creative-cloud/apps/integration-with-other-apps/manage-plugins/install-plugins-using-upia-tool.html) for a fresh installation and a same-ID upgrade from 0.4.5 to 0.4.6. An isolated offline test verified dummy-key retention across the upgrade and a normal Photoshop restart.

A separate instrumented 0.4.6 Developer Tools run used the same plugin JavaScript and a programmatic click on the native Generate button. One real 2× prediction with Creativity 8 sent a synthetic 1280 × 720 PNG and returned a 2560 × 1440 PNG. Photoshop’s exported Smart Object contents were byte-identical to the download. The original layer’s pixel hash was unchanged.

A Windows Photoshop 28.0.1 offline test of 0.4.9 used a synthetic 1927 x 1078 Smart Object extending beyond both sides of a 1920 x 1080 document. Both 1280 x 720 and 1920 x 1080 PNGs retained the edge markers. A synthetic 3840 x 2160 response was placed as an embedded Smart Object with a separate mask. No prediction was purchased for this check.

In 0.4.10, the Windows Photoshop test also verified the canvas warning against the actual PNG. For the same test layer positioned at x = -4 and y = 1, the upload omitted four columns on the left and three on the right. All remaining pixels matched the synthetic source. The test used a local response and preserved the original Smart Object.

In 0.4.14, a network-disabled Windows Photoshop 28.0.1 test cycled OG, HD and FHD and exercised Generate on a synthetic 3840 × 2160 document. The request contained the full 3840 × 2160 PNG at 1× with Creativity 8. A local test response returned those bytes and Photoshop embedded them as a separate 3840 × 2160 Smart Object. A separate native layout check measured the action row in a 240 × 222 panel.

Run `npm test` with Node.js 22.15+ for the offline suite. It requires no npm dependencies or account. For development, load `plugin/manifest.json` in Adobe UXP Developer Tools on a separate test profile. Package the `plugin` folder with Adobe’s Package command. Keep test files and credentials outside it.

### Release maintainers

Only distribute the reviewed CCX together with `SHA256SUMS.txt` and binary `SHA256SUMS.txt.sig`. The installer must be called `Crystal-Upscale-X.Y.Z.ccx`, with a matching stable `vX.Y.Z` tag. Publish the three files together under the repository owner. The signature covers exactly one ASCII line containing the lowercase SHA-256, two spaces, the versioned CCX filename and a final LF.

The maintainer uses PowerShell 7 on Windows with `scripts/sign-release.ps1 -KeyFile <private-path> -Installer <reviewed-ccx>`. This checks the installed package ID, version and file contents against the reviewed plugin directory before signing. The signing material stays outside the worktree, protected by Windows DPAPI for its owning Windows profile. End users never run the script. Preserve a secure recovery plan before public distribution. Losing the signing identity requires a manual upgrade to trust a replacement. Never commit or distribute private keys.

The updater requests manual redirects. Photoshop 28.0.1 on Windows follows GitHub asset redirects internally. It exposes the final URL but can hide intermediate hops. The plugin checks the exact API endpoint and reported final HTTPS location, including the repository asset path, before reading bytes. It verifies the project signature with the pinned RSA-3072 public key and validates file hashes independently.

## License

[MIT](LICENSE) covers this plugin’s code and original icons. This independent project is unaffiliated with Adobe, Replicate and the model author. The hosted service and model remain subject to their own terms.
