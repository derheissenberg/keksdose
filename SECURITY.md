# Security

Keksdose runs in two places. The command-line tool runs on your machine and in your GitHub workflow. The consent script runs in the browser of every visitor of your site. A fault in the script is the more serious one, because it runs on other people's websites.

## Report a problem

Please do not open a public issue for it. Use GitHub's private report instead: https://github.com/derheissenberg/keksdose/security/advisories/new

I am one person, so I cannot promise a time. I will answer as soon as I can, and I will say in the change log what was fixed and who found it, if you want to be named.

## Which version

Only the newest version gets fixes.

## What counts

- The consent script lets a tag or a cookie through before the visitor agreed, or records a choice the visitor did not make.
- A cookie name, a page text or a file from a vendor makes the tool write something into the report, the register or the banner that should not be there. These names come from strangers, and the tool treats them as data.
- The tool sends something to a place other than the site you scan and Google's public script for your Tag Manager container.

A site that is set up wrongly, and the question whether a site is lawful, are not security problems of this tool. For those, open a normal issue.
