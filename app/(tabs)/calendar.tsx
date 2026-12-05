import { ScreenPlaceholder } from '@/ui/ScreenPlaceholder';

export default function CalendarScreen() {
    return (
        <ScreenPlaceholder
            title="Календарь"
            subtitle="Загрузка по дням: видно, где ещё есть место, а где уже очередь."
            upcoming={[
                'Месяц с отметками заказов по дням',
                'Список заказов выбранного дня со временем выдачи',
                'Индикация загруженности: свободно, плотно, перегруз',
                'Быстрый переход к созданию заказа на выбранную дату',
            ]}
        />
    );
}
