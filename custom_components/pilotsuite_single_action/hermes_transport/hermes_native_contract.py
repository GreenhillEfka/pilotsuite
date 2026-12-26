"""One release-wide migration gate, shared byte-for-byte with native Core."""
# Native direct human/loopback feasibility passed; the actual product entry,
# owning view and mixed-version migration still require separate acceptance.
NATIVE_HERMES_READY = False

# Exact release pair must be re-pinned and independently accepted before activation.
NATIVE_HERMES_APP_VERSION = '0.1.0-alpha.143'
