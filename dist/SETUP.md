# Install Canvas File Audit

Canvas File Audit opens from an instructor’s course navigation. LTI 1.3 verifies the launch and supplies the course context. A separate Canvas OAuth2 API Developer Key provides read-only access to the content in that course. A Canvas root-account administrator must enable both keys.

## Host the deployment kit

Deploy the included Dockerfile or run the app on Node.js 22 or later. For a Node deployment, run `npm ci`, copy `.env.example` to `.env`, and run `npm start`. On Docker, provide those settings as runtime environment variables.

- Set `APP_ORIGIN` to the app’s public HTTPS origin, for example `https://file-audit.example.edu`. Terminate TLS at your hosting provider or reverse proxy and forward requests to the application port, which defaults to 3000. Allow up to 200 seconds for scan requests.
- Set `CANVAS_ORIGIN` to the Canvas HTTPS origin where you installed File Audit. Standard `school.beta.instructure.com` and `school.test.instructure.com` tenant domains select the matching LTI issuer and SSO endpoints. Explicit environment variables override those defaults. For a custom sandbox domain, set the values below. For self-hosted Canvas, use your instance’s issuer, authorization URL, and signing-key URL.
- Keep the Canvas client secret in your host’s secret settings or a local untracked `.env`. Run a single Node process. Browser transactions and access tokens are held in process memory and expire, and a restart requires instructors to relaunch from Canvas. The app discards the refresh token. It does not persist scan results or download file contents.
- Keep `/lti/login`, `/lti/launch`, `/oauth/callback`, `/lti/jwks`, and `/lti/config.json` reachable at the public origin. Canvas authentication protects the live audit; the public home page contains only sample data. The Canvas course navigation entry opens in a new tab.

### Instructure-hosted LTI settings

| Runtime variable | Beta | Test |
| --- | --- | --- |
| `LTI_ISSUER` | `https://canvas.beta.instructure.com` | `https://canvas.test.instructure.com` |
| `LTI_AUTHORIZE_URL` | `https://sso.beta.canvaslms.com/api/lti/authorize_redirect` | `https://sso.test.canvaslms.com/api/lti/authorize_redirect` |
| `LTI_JWKS_URL` | `https://sso.beta.canvaslms.com/api/lti/security/jwks` | `https://sso.test.canvaslms.com/api/lti/security/jwks` |

Use the keys and deployment ID visible in the same Canvas environment. After editing runtime variables in Sevalla, redeploy and reopen File Audit from the course navigation. If you use an earlier kit and see “Canvas sent an unrecognized login request,” set all three variables explicitly, then check the LTI client ID, deployment ID, and configured launch URL if the error persists.

## Register the LTI Developer Key

1. In Canvas Admin, open **Developer Keys**, then **+ Developer Key → + LTI Key**.
2. Choose the method **Enter URL** and use `https://YOUR-APP-HOST/lti/config.json`. For manual JSON, fetch and paste the same document. If prompted, set the redirect URI to `https://YOUR-APP-HOST/lti/launch`.
3. Save and switch the LTI key **On**. Copy the Client ID to `LTI_CLIENT_ID`.
4. In the pilot Canvas course, open **Settings → Apps → View App Configurations → + App**, select **By Client ID**, and install the tool. Retrieve the deployment ID from the app configuration details and put it in `LTI_DEPLOYMENT_IDS`. Separate multiple authorized deployments with commas.
5. Confirm **File Audit** is visible under **Settings → Navigation** and that the placement opens in a new tab. The configuration requests Canvas’s course and user ID substitutions. The app uses the signed user ID to verify that the instructor authorizing the Canvas API is the person who launched the tool.

## Register the Canvas API Developer Key

In Canvas Admin, open **Developer Keys → + Developer Key → + API Key**. Set the redirect URI to `https://YOUR-APP-HOST/oauth/callback`. Enable **Enforce Scopes** and **Allow Include Parameters**, grant the following read-only scopes, save, and switch the key **On**. Store the key’s client ID and secret as `CANVAS_API_CLIENT_ID` and `CANVAS_API_CLIENT_SECRET`, then restart or redeploy the Node app.

```text
url:GET|/api/v1/courses/:id
url:GET|/api/v1/courses/:course_id/files
url:GET|/api/v1/courses/:course_id/folders
url:GET|/api/v1/courses/:course_id/assignments
url:GET|/api/v1/courses/:course_id/pages
url:GET|/api/v1/courses/:course_id/pages/:url_or_id
url:GET|/api/v1/courses/:course_id/discussion_topics
url:GET|/api/v1/courses/:course_id/modules
url:GET|/api/v1/courses/:course_id/modules/:module_id/items
url:GET|/api/v1/courses/:course_id/quizzes
url:GET|/api/v1/courses/:course_id/quizzes/:quiz_id/questions
url:GET|/api/quiz/v1/courses/:course_id/quizzes/:assignment_id
url:GET|/api/quiz/v1/courses/:course_id/quizzes/:assignment_id/items
```

Launch **File Audit** from the pilot course as an instructor, authorize Canvas access, and select **Run scan**. Verify that a known page attachment and module file both show as linked, a fixture with no links appears in the review list, and a student cannot launch. If Canvas shows missing coverage, expand **Scan coverage** to see the source and error.

### If Canvas omits the syllabus

On the API Developer Key used by `CANVAS_API_CLIENT_ID`, open **Edit**, check **Allow Include Parameters**, and save. Make the change in the Canvas environment where you run the scan. Close the File Audit tab and launch it again from the course so it uses a fresh authorization. Run the scan again. Canvas may return an empty value for a blank syllabus. If the API leaves out the field entirely, File Audit keeps syllabus coverage incomplete. [Canvas API include parameters](https://developerdocs.instructure.com/services/canvas/oauth2/file.developer_keys#canvas-api-includes)

## What the results mean

The scanner checks Canvas file links and embeds in assignment descriptions, pages, discussion and announcement prompts and attachments, the syllabus, direct module file items, and quiz content returned by the Classic and New Quizzes APIs. It includes unpublished content when the instructor’s Canvas API permissions make it available.

For New Quizzes, the scanner checks question HTML and image URLs supplied in the quiz item data. An image can count as a course-file reference when the API response identifies a file in that course. Images hosted separately by New Quizzes do not establish a link to a course file. [New Quiz Items API](https://developerdocs.instructure.com/services/canvas/resources/new_quiz_items)

**No references** means the scanner found no link in the supported sources it could read. Links inside uploaded documents, content in other courses, discussion replies, student work, third-party tools, and question bank content the API does not expose are outside the scan. If a supported source fails or a quiz may contain unexposed bank questions, files without detected links get **Needs review** status. The app never modifies Canvas files or course content.

- [Canvas LTI Developer Key configuration](https://developerdocs.instructure.com/services/canvas/external-tools/lti/file.lti_dev_key_config)
- [Canvas LTI launch flow](https://developerdocs.instructure.com/services/canvas/external-tools/lti/file.lti_launch_overview)
- [Canvas OAuth2 Developer Keys and scopes](https://developerdocs.instructure.com/services/canvas/oauth2/file.developer_keys)
