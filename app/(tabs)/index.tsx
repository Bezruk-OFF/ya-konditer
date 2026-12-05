import { ScreenPlaceholder } from '@/ui/ScreenPlaceholder';

export default function TodayScreen() {
    return (
        <ScreenPlaceholder
            title="Сегодня"
            subtitle="Стартовый экран: что нужно сделать прямо сейчас и кому что отдать."
            upcoming={[
                'Просроченные заказы — красным, чтобы не потерять клиента',
                'Заказы на сегодня и на завтра с временем выдачи',
                'Сумма к оплате: сколько должны доплатить клиенты',
                'Напоминания о сроках и о неоплаченной предоплате',
            ]}
        />
    );
}
