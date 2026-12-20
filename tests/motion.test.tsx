import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Expand, Odometer } from '../src/components/motion'

it('접힌 내용은 누를 수 없고(inert), 펼치면 풀린다', () => {
  expect(renderToStaticMarkup(<Expand open={false}>a</Expand>)).toContain('inert')
  expect(renderToStaticMarkup(<Expand open>a</Expand>)).not.toContain('inert')
})

it('굴러가는 숫자는 자리마다 칸 하나, 읽어 주는 값은 원래 숫자', () => {
  const html = renderToStaticMarkup(<Odometer value={105} />)
  expect(html).toContain('aria-label="105"')
  expect(html.match(/--d:\d/g)).toEqual(['--d:1', '--d:0', '--d:5'])
})
