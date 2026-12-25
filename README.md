# imgix-emulator

A local emulator for the [imgix](https://imgix.com) Rendering API. Point your application at it during development and imgix URLs, including signed ones, are rendered on your own machine.

The goal is to show a reasonable picture for an imgix URL, not to reproduce imgix pixel by pixel. Do not use it in production.

This is an unofficial project. It is not affiliated with or endorsed by imgix.

## Quick start

Create `imgix-emulator.yml`:

```yaml
sources:
  - name: my-proxy
    type: web_proxy
    secureUrlToken: local-token
```

Start the emulator with Docker. The image supports `linux/amd64` and `linux/arm64`.

```bash
docker run --rm -p 127.0.0.1:8080:8080 -v "$PWD/imgix-emulator.yml:/config/imgix-emulator.yml:ro" ghcr.io/tomoasleep/imgix-emulator
```

Open <http://localhost:8080/> and paste an imgix URL. The emulator redirects to the same path and query on the local source.

Keep `port: 8080` in the configuration when you use this command. In a container, `localhost` is the container itself. Use `host.docker.internal` (Docker Desktop) or a Compose service name to reach an origin outside it.

To run it from a checkout, you need Node.js 24 or later and pnpm:

```bash
pnpm install
pnpm start
```

## How a source is selected

The `Host` header selects the source. A source named `photos` answers to:

- `photos.localhost`, on any port. Major browsers resolve `*.localhost` to your machine without any setup.
- `photos.imgix.net`
- every host in `domains`

Some HTTP clients and system resolvers do not resolve `*.localhost`. Add the name to `/etc/hosts` for those.

Some imgix client libraries reject a domain with a port (imgix-rb, for example). Serve the emulator on port 80 and turn HTTPS off in the client. Binding port 80 usually needs elevated privileges, so publish it with Docker (`-p 127.0.0.1:80:8080`) or put a reverse proxy that keeps the `Host` header in front.

```ruby
Imgix::Client.new(domain: "photos.localhost", secure_url_token: "local-token", use_https: false)
```

## Configuration

The emulator reads `imgix-emulator.yml` in the current directory, or the file given with `--config`. `${NAME}` is replaced with the environment variable `NAME`. See [imgix-emulator.example.yml](imgix-emulator.example.yml) for a complete example.

| Key | Default | Description |
| --- | --- | --- |
| `host` | `127.0.0.1` | Address to listen on. `--host` overrides it. |
| `port` | `8080` | Port to listen on. `--port` overrides it. |
| `fontsDir` | | Directory of additional font files. |
| `sources` | | List of sources. |

Every source takes these keys:

| Key | Description |
| --- | --- |
| `name` | Subdomain of the source. |
| `type` | `web_proxy`, `web_folder` or `s3`. |
| `secureUrlToken` | Requires signed URLs when set. Required for `web_proxy`. |
| `defaultParams` | Default rendering parameters. |
| `domains` | Custom domains. |

### `web_proxy`

The path is the encoded URL of the original image: `http://my-proxy.localhost:8080/https%3A%2F%2Fexample.com%2Fa.png?w=200&s=...`

Optional origin authentication: `basicAuth` (`username`, `password`), `requestHandshake` and `requestSigningKey`.

The emulator fetches any URL that is signed with the token, including addresses on your local network. Do not expose it to an untrusted network.

### `web_folder`

`baseUrl` is prepended to the path. It accepts the same origin authentication as `web_proxy`.

### `s3`

| Key | Description |
| --- | --- |
| `bucket` | Bucket name. |
| `prefix` | Prepended to the path. |
| `region` | Defaults to `us-east-1`. |
| `endpoint` | Endpoint of an S3-compatible service. Path-style requests are used when it is set. |
| `accessKeyId`, `secretAccessKey` | When omitted, the default credential chain of the AWS SDK is used. |

If the endpoint uses a private certificate, such as [AWS Emulator](https://github.com/aws/aws-emulator), pass its CA with `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`.

## What is emulated

- **Signing**: `s` is the MD5 of the token, path and query. A missing or wrong signature returns 403.
- **Expiration**: `expires` returns 404 after the timestamp, and sets `max-age` before it.
- **Layers**: `mark`, `blend` and `mask` accept absolute and relative URLs. A URL that belongs to a configured source is rendered inside the emulator with its own parameters. This also works when a web proxy path is an imgix URL.
- **Passthrough**: the original file is returned when there are no rendering parameters, or when it is not an image.

| Group | Parameters |
| --- | --- |
| Size | `w` `h` `fit` `crop` `ar` `dpr` `rect` `min-w` `max-w` `min-h` `max-h` `fp-x` `fp-y` `fp-z` `trim` |
| Fill, border and padding | `bg` `fill` (`solid`, `blur`) `fill-color` `border` (and each side) `border-radius` `border-radius-inner` `pad` (and each side) |
| Rotation | `rot` `flip` `orient` |
| Adjustment and stylize | `bri` `con` `exp` `gam` `sat` `hue` `invert` `sharp` `blur` `px` `monochrome` `sepia` |
| Mask | `mask` (`corners`, `ellipse`, URL) `corner-radius` `mask-bg` |
| Watermark | `mark` `mark-base` `mark-align` `mark-anchor` `mark-x` `mark-y` `mark-w` `mark-h` `mark-fit` `mark-scale` `mark-pad` `mark-alpha` |
| Blend | `blend` `blend-color` `blend-mode` `blend-align` `blend-anchor` `blend-x` `blend-y` `blend-w` `blend-h` `blend-fit` `blend-crop` `blend-size` `blend-pad` `blend-alpha` |
| Text | `txt` `txt-font` `txt-size` `txt-color` `txt-align` `txt-x` `txt-y` `txt-width` `txt-h` `txt-pad` `txt-fit` `txt-clip` `txt-lead` `txt-track` `txt-weight` `txt-style` `txt-line` `txt-line-color` `txt-shad` `txt-alpha` |
| Output | `fm` (`jpg`, `pjpg`, `png`, `png8`, `png32`, `webp`, `avif`, `gif`, `tiff`) `q` `lossless` `auto` (`format`, `compress`) `dl` |

Base64 variants such as `txt64`, indexed layers such as `mark[1]`, and the `~text` endpoint are supported. Other parameters are ignored.

## Known differences

- Text uses the fonts installed on your machine, or in `fontsDir`. A missing font is replaced, so line breaks and glyphs can differ from imgix. The Docker image contains Liberation, Noto Sans CJK and Noto Color Emoji.
- The strength of adjustments and effects is an approximation.
- There is no face or object detection. `crop=faces` and `fit=facearea` crop to the center unless another alignment is given, and `crop=edges` and `crop=auto` use a saliency heuristic.
- Animated images are rendered as their first frame, and PDF and video are not rendered.
- Responses are not cached. `Cache-Control` is `no-cache` unless `expires` is set.
- HTTPS is not served. Put a reverse proxy in front if you need it.

## Development

```bash
pnpm test
pnpm typecheck
```

Pushing a tag such as `v0.1.0` publishes the image to the GitHub Container Registry.

## License

[MIT](LICENSE)
