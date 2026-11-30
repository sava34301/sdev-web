/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

interface Props {
  name?: string
  firstName?: string
  username?: string
  siteUrl?: string
  ideUrl?: string
  dialectsUrl?: string
  docsUrl?: string
}

function resolveDisplayName(props: { name?: unknown; firstName?: unknown; username?: unknown }): string | undefined {
  for (const raw of [props.firstName, props.name, props.username]) {
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim()
    }
  }
  return undefined
}

const Email = ({
  name,
  firstName,
  username,
  siteUrl = 'https://web.sdev.codes',
  ideUrl = 'https://web.sdev.codes/ide',
  dialectsUrl = 'https://web.sdev.codes/dialects',
  docsUrl = 'https://web.sdev.codes/docs',
}: Props) => {
  const displayName = resolveDisplayName({ name, firstName, username })

  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>
        {displayName
          ? `${displayName}, meet the new Paper & Ink sdev website, faster IDE, personal dialects, sdev:ai, and OCE.`
          : 'Meet the new Paper & Ink sdev website, faster IDE, personal dialects, sdev:ai, and OCE.'}
      </Preview>
      <Body style={main}>
        <Container style={outerContainer}>
          <Section style={paperShell}>
            {/* Top header bar matching SiteNav */}
            <Section style={navBar}>
              <Text style={brandRow}>
                <span style={brandMark}>s</span>
                <span style={brandWord}>sdev</span>
                <span style={pillBadge}>NEW RELEASE</span>
              </Text>
            </Section>

            <Section style={contentBody}>
              <Heading style={h1}>
                A new look for sdev — and a bigger language inside.
              </Heading>

              <Text style={text}>
                {displayName ? `Hi ${displayName},` : 'Hi there,'}
              </Text>

              <Text style={text}>
                We redesigned the sdev website with our new <strong>Paper &amp; Ink</strong> look and shipped major
                upgrades to the language and browser IDE. Sign in to try it and run your first program in seconds.
              </Text>

              <Section style={ctaWrap}>
                <Button style={button} href={ideUrl}>Sign in &amp; open the IDE →</Button>
              </Section>

              <Hr style={hr} />

              <Text style={sectionTitle}>What's new on the website</Text>
              <Text style={text}>
                • <strong>Paper &amp; Ink design:</strong> Warm editorial typography, crisp hairline borders, light &amp; ink dark themes, and live interactive examples.<br />
                • <strong>Much faster IDE:</strong> The online editor now opens in seconds, loading extra tools only when you need them.<br />
                • <strong>Updated Docs:</strong> Fresh guides for <code style={inlineCode}>sdev:ai</code>, personal dialects, and the Ontological Causal Engine.
              </Text>

              <Text style={sectionTitle}>New language features</Text>
              <Text style={text}>
                • <strong>SDEV v2 (Prism):</strong> Self-hosted compiler with fast bytecode and native execution.<br />
                • <strong>Personal Dialects:</strong> Invent your own syntax in pure <code style={inlineCode}>.sdev</code> files and run it directly in the IDE or CLI.<br />
                • <strong>sdev:ai &amp; Code Understander:</strong> Write in <code style={inlineCode}>!#ai</code> shorthand or plain style and let sdev turn your intent into working code.<br />
                • <strong>Ontological Causal Engine (OCE):</strong> Build causal worlds and learning simulations right in sdev.
              </Text>

              <Section style={codeCard}>
                <Text style={cardTitle}>TRY IT IN THE BROWSER</Text>
                <Text style={code}>
                  {`forge greeting be "${displayName ? `Welcome back, ${displayName}` : 'Welcome back to sdev'}"\nconjure greet(msg) :: speak(msg) ;;\ngreet(greeting)`}
                </Text>
              </Section>

              <Text style={text}>
                Visit <Link href={siteUrl} style={link}>the new homepage</Link>, craft a custom syntax in{' '}
                <Link href={dialectsUrl} style={link}>Dialect Studio</Link>, or explore the{' '}
                <Link href={docsUrl} style={link}>documentation</Link>.
              </Text>
            </Section>
          </Section>

          <Text style={footer}>
            sdev · Sign in anytime at{' '}
            <Link href={siteUrl} style={footerLink}>web.sdev.codes</Link>.
          </Text>
        </Container>
      </Body>
    </Html>
  )
}

export const template = {
  component: Email,
  subject: (data: Record<string, unknown>) => {
    const displayName = resolveDisplayName(data)
    return displayName
      ? `${displayName}, sdev has a new look — and major new language features`
      : 'sdev has a new look — and major new language features'
  },
  displayName: "What's new — redesign & language features",
  previewData: {
    name: 'Alex',
    siteUrl: 'https://web.sdev.codes',
    ideUrl: 'https://web.sdev.codes/ide',
    dialectsUrl: 'https://web.sdev.codes/dialects',
    docsUrl: 'https://web.sdev.codes/docs',
  },
} satisfies TemplateEntry

const main = {
  backgroundColor: '#ffffff',
  fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif",
}
const outerContainer = {
  padding: '24px 16px',
  maxWidth: '600px',
}
const paperShell = {
  backgroundColor: '#F7F5F0',
  border: '1px solid #DBD7CE',
  borderRadius: '14px',
  overflow: 'hidden' as const,
}
const navBar = {
  padding: '16px 26px',
  borderBottom: '1px solid #DBD7CE',
  backgroundColor: '#EFECE5',
}
const brandRow = {
  margin: 0,
  lineHeight: '26px',
}
const brandMark = {
  display: 'inline-block',
  width: '24px',
  height: '24px',
  lineHeight: '24px',
  textAlign: 'center' as const,
  backgroundColor: '#13161B',
  color: '#C6FF29',
  fontFamily: "'Bricolage Grotesque', Arial, sans-serif",
  fontWeight: 'bold' as const,
  fontSize: '14px',
  borderRadius: '6px',
  marginRight: '9px',
}
const brandWord = {
  fontFamily: "'Bricolage Grotesque', Arial, sans-serif",
  fontSize: '18px',
  fontWeight: 'bold' as const,
  color: '#13161B',
  letterSpacing: '-0.02em',
  marginRight: '10px',
}
const pillBadge = {
  display: 'inline-block',
  backgroundColor: '#C6FF29',
  color: '#13161B',
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '10px',
  fontWeight: 'bold' as const,
  letterSpacing: '0.08em',
  padding: '2px 8px',
  borderRadius: '999px',
  verticalAlign: 'middle',
}
const contentBody = {
  padding: '26px 26px 22px',
}
const h1 = {
  fontFamily: "'Bricolage Grotesque', Arial, sans-serif",
  fontSize: '28px',
  fontWeight: 'bold' as const,
  color: '#13161B',
  letterSpacing: '-0.02em',
  lineHeight: '1.2',
  margin: '0 0 18px',
}
const text = {
  fontSize: '15px',
  color: '#3A3F47',
  lineHeight: '1.65',
  margin: '0 0 16px',
}
const sectionTitle = {
  fontFamily: "'Bricolage Grotesque', Arial, sans-serif",
  fontSize: '17px',
  fontWeight: 'bold' as const,
  color: '#13161B',
  letterSpacing: '-0.01em',
  margin: '22px 0 10px',
}
const ctaWrap = { margin: '22px 0 8px' }
const button = {
  backgroundColor: '#0A704E',
  color: '#ffffff',
  fontSize: '14px',
  borderRadius: '999px',
  fontWeight: 'bold' as const,
  padding: '12px 24px',
  textDecoration: 'none',
  display: 'inline-block',
}
const codeCard = {
  backgroundColor: '#13161B',
  border: '1px solid #262B33',
  borderRadius: '10px',
  padding: '16px 18px',
  margin: '18px 0',
}
const cardTitle = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '11px',
  color: '#C6FF29',
  textTransform: 'uppercase' as const,
  letterSpacing: '0.08em',
  margin: '0 0 8px',
}
const code = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '13px',
  color: '#EFF2EC',
  whiteSpace: 'pre-wrap' as const,
  margin: 0,
  lineHeight: '1.6',
}
const inlineCode = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '12.5px',
  backgroundColor: '#EFECE5',
  border: '1px solid #DBD7CE',
  color: '#13161B',
  padding: '1px 5px',
  borderRadius: '4px',
}
const link = { color: '#0A704E', fontWeight: '600' as const, textDecoration: 'underline' }
const hr = { borderColor: '#DBD7CE', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#6B7078', margin: '18px 0 0', textAlign: 'center' as const, lineHeight: '1.5' }
const footerLink = { color: '#545A64', textDecoration: 'underline' }