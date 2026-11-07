import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Body, Busy, Button, Card, Field, Heading, Notice, Screen, StampBadge, Title } from './ui';

function Gallery() {
  return (
    <SafeAreaProvider>
      <Screen>
        <Title>Components</Title>
        <Heading>Buttons</Heading>
        <Button label="Primary action" onPress={() => {}} />
        <Button kind="secondary" label="Secondary action" onPress={() => {}} />
        <Button kind="danger" label="Remove from case" onPress={() => {}} />
        <Button label="Disabled action" onPress={() => {}} disabled />
        <Heading>Fields</Heading>
        <Field label="Title" help="Becomes part of the file name." value="Living room carpet stain" onChangeText={() => {}} />
        <Field label="What it shows" value="" placeholder="Describe what someone will see or hear." multiline onChangeText={() => {}} />
        <Heading>Timestamp status</Heading>
        <View style={{ gap: 4 }}>
          <StampBadge status="unstamped" />
          <StampBadge status="pending" />
          <StampBadge status="confirmed" />
        </View>
        <Heading>Notices</Heading>
        <Notice>Package ready. Save it to a USB drive or your files.</Notice>
        <Notice tone="warning">Item 2 has not been timestamped yet.</Notice>
        <Notice tone="error">Item 3 needs a description of what it shows.</Notice>
        <Card>
          <Body>#1 · Call with landlord</Body>
          <Body muted>Note · 64 B</Body>
          <StampBadge status="confirmed" />
        </Card>
        <Busy label="Working…" />
      </Screen>
    </SafeAreaProvider>
  );
}

const meta: Meta<typeof Gallery> = { title: 'Components/Gallery', component: Gallery };
export default meta;
export const AllComponents: StoryObj<typeof Gallery> = {};
