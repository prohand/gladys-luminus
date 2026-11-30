# Security policy

## Supported versions

Only the latest release of the Luminus integration receives security fixes. Update
the integration from Gladys before reporting a problem.

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub: open the [Security tab](https://github.com/prohand/gladys-luminus/security)
of this repository, then **Report a vulnerability**.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords, e-mail addresses, EAN numbers
  and addresses first).

The fix ships as a new version of the integration, and the advisory is published
once users can update.

## Scope

In scope: the code of this repository and the Docker image it publishes.

The integration stores your My Luminus e-mail address and password in the Gladys
configuration and sends them only to `login.luminus.be`. A way to read them from
outside Gladys, or to make the integration send them elsewhere, is in scope.

Out of scope: Gladys Assistant itself (report to
[GladysAssistant/Gladys](https://github.com/GladysAssistant/Gladys/security)) and
the third-party services and APIs this integration talks to (My Luminus,
Energy-Charts): report their problems to Luminus or to Fraunhofer ISE.
