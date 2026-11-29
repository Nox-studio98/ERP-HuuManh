import {VStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Badge} from '@astryxdesign/core/Badge';
import {List, ListItem} from '@astryxdesign/core/List';
import {Container, PageHead} from '../shell';
import {href} from '../router';

export type Entry = {group: string; title: string; sample: string; note?: string};
const NAMES: Record<string, string> = {A: 'A. Mua lẻ', B: 'B. Tài khoản khách', C: 'C. Giỏ quà và trang tĩnh', D: 'D. Khách sỉ và nhà cung cấp'};

export function IndexPage({entries}: {entries: Entry[]}) {
  return (
    <Container gap={6}>
      <PageHead title="Rau Huy Hùng — concept giao diện Astryx" sub={`${entries.length} màn hình mẫu, dữ liệu giả. Bản mẫu để chủ duyệt, chưa dùng cho production.`} end={<Badge variant="info" label="Astryx 0.7.17" />} />
      <Grid columns={{minWidth: 320, max: 2}} gap={5} align="start">
        {Object.keys(NAMES).map(g => (
          <Card key={g} padding={4}>
            <VStack gap={2}>
              <Heading level={2}>{NAMES[g]}</Heading>
              <List hasDividers density="compact">
                {entries.filter(e => e.group === g).map(e => <ListItem key={e.sample} label={e.title} description={e.sample} href={href(e.sample)} />)}
              </List>
            </VStack>
          </Card>
        ))}
      </Grid>
    </Container>
  );
}
